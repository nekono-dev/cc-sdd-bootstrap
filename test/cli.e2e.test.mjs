import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { catalog, DEPLOY_DIR } from "../lib/catalog.mjs";
import { renderDefinitions } from "../lib/agent-definitions.mjs";
import { fingerprint } from "../.agent-hooks/cc-sdd-bootstrap/freshness-rules.mjs";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(packageRoot, "bin/cc-sdd-bootstrap.mjs");

/** 対象ごとの分離（CODEX_HOME・HOME を一時ディレクトリにした環境）。利用者の ~/.codex に触れないため */
const isolations = new Map();

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-e2e-new-"));
  const initialized = spawnSync("git", ["init", "--quiet"], { cwd: root, encoding: "utf8" });
  assert.equal(initialized.status, 0, initialized.stderr);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "cli-e2e-codex-"));
  const codexHome = path.join(base, "codex");
  const home = path.join(base, "home");
  fs.mkdirSync(codexHome);
  fs.mkdirSync(home);
  isolations.set(root, { codexHome, home, env: { ...process.env, CODEX_HOME: codexHome, HOME: home } });
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  });
  return root;
}

/** cwd を含む対象の分離環境を求める。対応が無ければ例外（分離なしでの実行を防ぐ） */
function isolationOf(cwd) {
  let dir = cwd;
  while (!isolations.has(dir)) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`分離の環境がありません: ${cwd}`);
    dir = parent;
  }
  return isolations.get(dir);
}

function run(root, args) {
  return spawnSync(process.execPath, [entry, ...args], { cwd: root, encoding: "utf8", env: isolationOf(root).env });
}

function runOrSkip(t, root, args) {
  const result = run(root, args);
  if (result.error) {
    t.skip(`子プロセスを起動できません: ${result.error.code}`);
    return null;
  }
  return result;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

test("一時の git リポジトリで init・利用者設定を保つ update を通して実行できる", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);

  const config = path.join(root, ".cc-sdd-bootstrap.json");
  const claudeSettings = path.join(root, ".claude/settings.json");
  const codexHooks = path.join(root, ".codex/hooks.json");
  const ignore = path.join(root, ".gitignore");
  const deploy = path.join(root, ".agent-hooks/cc-sdd-bootstrap");
  for (const file of [config, claudeSettings, codexHooks, ignore,
    path.join(deploy, "install-cc-sdd.mjs"), path.join(deploy, "install-rules.mjs"),
    path.join(deploy, "config-schema.mjs"), path.join(deploy, "stop-notice-rules.mjs"),
    path.join(deploy, "agent-section-claude.md"), path.join(deploy, "agent-section-codex.md")]) {
    assert.ok(fs.existsSync(file), `${path.relative(root, file)} がありません`);
  }

  const claude = readJson(claudeSettings);
  claude.hooks.UserPromptSubmit.push({ hooks: [{ type: "command", command: "利用者の同じ組のフック" }] });
  claude.hooks.UserPromptSubmit.push({ matcher: "利用者の組", hooks: [{ type: "command", command: "利用者の別の組" }] });
  claude.userSetting = "保持する値";
  fs.writeFileSync(claudeSettings, `${JSON.stringify(claude, null, 2)}\n`);

  const codex = readJson(codexHooks);
  // Codex 向けの登録が 0 件のとき、init は hooks の鍵の無い設定を作る（利用者が足す前提で形を用意する）
  codex.hooks ??= {};
  codex.hooks.SessionStart ??= [];
  codex.hooks.SessionStart.push({ hooks: [{ type: "command", command: "利用者の同じ組のフック" }] });
  codex.hooks.SessionStart.push({ matcher: "利用者の組", hooks: [{ type: "command", command: "利用者の別の組" }] });
  codex.userSetting = "保持する値";
  fs.writeFileSync(codexHooks, `${JSON.stringify(codex, null, 2)}\n`);

  const userIgnoreLine = "# 利用者の除外設定";
  fs.appendFileSync(ignore, `${userIgnoreLine}\n`);
  const updated = runOrSkip(t, root, ["update"]);
  if (!updated) return;
  assert.equal(updated.status, 0, updated.stderr);
  for (const [file, event] of [[claudeSettings, "UserPromptSubmit"], [codexHooks, "SessionStart"]]) {
    const hooks = readJson(file);
    assert.equal(hooks.userSetting, "保持する値");
    assert.ok(hooks.hooks[event].some((group) => group.hooks?.some((hook) => hook.command === "利用者の同じ組のフック")));
    assert.ok(hooks.hooks[event].some((group) => group.matcher === "利用者の組"));
  }
  assert.match(fs.readFileSync(ignore, "utf8"), /^# 利用者の除外設定$/m);
  const repeated = runOrSkip(t, root, ["update"]);
  if (!repeated) return;
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /変更はありません/);

  // 不要になった subagents の値（不正なもの）は失敗させず、案内だけを出し、設定の内容は変えない（要件 6.2・6.3）
  const configText = fs.readFileSync(config, "utf8");
  const broken = { ...readJson(config), subagents: { maxModel: { claude: "fable" } } };
  const brokenText = `${JSON.stringify(broken, null, 2)}\n`;
  fs.writeFileSync(config, brokenText);
  const kept = runOrSkip(t, root, ["update"]);
  if (!kept) return;
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(kept.stdout, /不要になった設定のキーが残っています: subagents。/);
  assert.equal(fs.readFileSync(config, "utf8"), brokenText);
  fs.writeFileSync(config, configText);

});

test("git の最上位でない場所では何も変更しない", (t) => {
  const root = temporary(t);
  const nested = path.join(root, "subdir");
  fs.mkdirSync(nested);
  const before = fs.readdirSync(root).sort();
  const result = runOrSkip(t, nested, ["init"]);
  if (!result) return;
  assert.equal(result.status, 1);
  assert.match(result.stderr, /git リポジトリの最上位/);
  assert.deepEqual(fs.readdirSync(root).sort(), before);
  assert.deepEqual(fs.readdirSync(nested), []);
});

test("シンボリックリンクを通る変更先では何も変更しない", (t) => {
  const root = temporary(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "cli-e2e-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(root, ".claude"), "dir");
  const before = fs.readdirSync(root).sort();
  const result = runOrSkip(t, root, ["init"]);
  if (!result) return;
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\.claude\/settings\.json/);
  assert.match(result.stderr, /シンボリックリンク/);
  assert.deepEqual(fs.readdirSync(root).sort(), before);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test("未対応の指定は変更せず、問題と使い方を表示して失敗する", (t) => {
  const root = temporary(t);
  const result = runOrSkip(t, root, ["init", "--force"]);
  if (!result) return;
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--force/);
  assert.match(result.stderr, /使い方/);
  assert.deepEqual(fs.readdirSync(root), [".git"]);
});

test("init の後の update で静的な役割定義が作られ、設定の上限を変えても定義は変わらず、知らせは差分が無くても表示される", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);

  const claudeHooks = JSON.stringify(readJson(path.join(root, ".claude/settings.json")));
  const codexHooks = JSON.stringify(readJson(path.join(root, ".codex/hooks.json")));
  assert.doesNotMatch(claudeHooks, /subagent-check\.mjs|work-branch-gate\.mjs/);
  assert.doesNotMatch(codexHooks, /subagent-check\.mjs|work-branch-gate\.mjs/);
  const agents = (dir, pattern) => fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)).filter((name) => pattern.test(name)).sort() : [];
  assert.deepEqual(agents(".claude/agents", /^cc-sdd-.*\.md$/), [
    "cc-sdd-debug-sonnet.md", "cc-sdd-implement-haiku.md", "cc-sdd-investigate-haiku.md", "cc-sdd-review-sonnet.md",
  ]);
  assert.deepEqual(agents(".codex/agents", /^cc_sdd_.*\.toml$/), ["cc_sdd_implement.toml"]);
  assert.ok(!fs.existsSync(path.join(root, ".agent-hooks/cc-sdd-bootstrap/subagent-check.mjs")));
  assert.ok(!fs.existsSync(path.join(root, ".agent-hooks/cc-sdd-bootstrap/subagent-roles.mjs")));
  assert.ok(fs.existsSync(path.join(root, ".agent-hooks/cc-sdd-bootstrap/delegate.mjs")));

  // 差分が無い 2 回目でも、設定から作るファイルの知らせを落とさない
  const repeated = runOrSkip(t, root, ["update"]);
  if (!repeated) return;
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /変更はありません/);

  // 子の上限を変えても定義は変わらない（静的な定義。上限の設定は使われない）
  const config = path.join(root, ".cc-sdd-bootstrap.json");
  fs.writeFileSync(config, `${JSON.stringify({ ...readJson(config), subagents: { maxModel: { claude: "sonnet" } } }, null, 2)}\n`);
  const lowered = runOrSkip(t, root, ["update"]);
  if (!lowered) return;
  assert.equal(lowered.status, 0, lowered.stderr);
  assert.equal(agents(".claude/agents", /^cc-sdd-.*\.md$/).length, 4);
  assert.doesNotMatch(lowered.stdout, /削除: .*cc-sdd-.*-opus\.md/);
});

test("定義のファイルに差分が無く設定の変更で新しい知らせだけが生じる update でも、知らせを表示する（1.2）", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  const settled = runOrSkip(t, root, ["update"]);
  if (!settled) return;
  assert.equal(settled.status, 0, settled.stderr);
  const novel = /不要になった設定のキーが残っています: subagents/;
  assert.doesNotMatch(settled.stdout, novel);

  const config = path.join(root, ".cc-sdd-bootstrap.json");
  const current = readJson(config);
  current.subagents = { maxModel: { claude: "sonnet" } };
  fs.writeFileSync(config, `${JSON.stringify(current, null, 2)}\n`);
  const changed = runOrSkip(t, root, ["update"]);
  if (!changed) return;
  assert.equal(changed.status, 0, changed.stderr);
  assert.match(changed.stdout, /変更はありません。/);
  assert.match(changed.stdout, novel);
});

test("一時の git リポジトリで init すると承認の記録がカタログの Codex の登録数だけ書かれる", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  assert.match(initialized.stdout, /Codex のフックの承認の記録を書きました/);
  assert.ok(!initialized.stdout.includes("信頼の承認が必要です"), initialized.stdout);

  const config = path.join(isolationOf(root).codexHome, "config.toml");
  const written = fs.readFileSync(config, "utf8");
  // 期待値はカタログの Codex 向けの登録数（承認の記録は 1 件ずつ書かれる）
  const codexHookCount = catalog.hooks.filter((hook) => hook.tools.includes("codex")).length;
  assert.equal((written.match(/trusted_hash/g) ?? []).length, codexHookCount);
  for (const name of ["codex-trust.mjs", "codex-trust-rules.mjs"]) {
    assert.ok(fs.existsSync(path.join(root, ".agent-hooks/cc-sdd-bootstrap", name)), `${name} が導入先に写されていません`);
  }

});

// ---- 古い導入先への更新（feasibility の撤去。要件 5.1〜5.6） ----

const SECTION_BEGIN = "<!-- cc-sdd-bootstrap:begin（この区画は cc-sdd の導入のたびに書き足される。編集しない） -->";
const SECTION_END = "<!-- cc-sdd-bootstrap:end -->";
const OLD_SECTION_BODY = "古い区画: feasibility の関門と記録を案内する。";
const FEASIBILITY_FILES = [
  ".agent-hooks/cc-sdd-bootstrap/feasibility-gate.mjs",
  ".agent-hooks/cc-sdd-bootstrap/feasibility-gate-rules.mjs",
];
const FEASIBILITY_COMMAND_MARK = "/.agent-hooks/cc-sdd-bootstrap/feasibility-gate.mjs";
const USER_HOOK = "echo user-hook";

/** 撤去前の feasibility の登録（UserPromptSubmit・両ツール）。形は撤去前の catalog と同じ */
const feasibilityHook = {
  claude: `node "$CLAUDE_PROJECT_DIR/.agent-hooks/cc-sdd-bootstrap/feasibility-gate.mjs" user-prompt-submit --tool claude`,
  codex: `node "$(git rev-parse --show-toplevel)/.agent-hooks/cc-sdd-bootstrap/feasibility-gate.mjs" user-prompt-submit --tool codex`,
};

/** 設定の JSON に含まれる全てのフックの command */
function hookCommands(file) {
  const hooks = readJson(file).hooks ?? {};
  return Object.values(hooks).flat().flatMap((group) => group.hooks ?? []).map((hook) => hook.command ?? "");
}

/** 旧い導入の状態を作る。init 済みの導入先に、feasibility の登録・配置物・旧い区画・利用者のフックを書き足す */
function stageStaleInstall(root) {
  const claudeSettings = path.join(root, ".claude/settings.json");
  const codexHooks = path.join(root, ".codex/hooks.json");
  for (const [file, command] of [[claudeSettings, feasibilityHook.claude], [codexHooks, feasibilityHook.codex]]) {
    const hooks = readJson(file);
    hooks.hooks.UserPromptSubmit.push({ hooks: [{ type: "command", command, timeout: 10 }] });
    hooks.hooks.UserPromptSubmit.push({ hooks: [{ type: "command", command: USER_HOOK, timeout: 10 }] });
    fs.writeFileSync(file, `${JSON.stringify(hooks, null, 2)}\n`);
  }
  for (const file of FEASIBILITY_FILES) fs.writeFileSync(path.join(root, file), "console.log(\"旧い配置物\");\n");
  fs.writeFileSync(path.join(root, "CLAUDE.md"), `# 標準の Claude 文書\n\n${SECTION_BEGIN}\n\n${OLD_SECTION_BODY}\n\n${SECTION_END}\n`);
  fs.writeFileSync(path.join(root, "AGENTS.md"), `# 標準の Codex 文書\n\n${SECTION_BEGIN}\n\n${OLD_SECTION_BODY}\n\n${SECTION_END}\n`);
  // 区画の書き換えは導入済みの状態（状態ファイル）があるときだけ行われるため、導入済みの印を置く
  fs.mkdirSync(path.join(root, ".cache"), { recursive: true });
  fs.writeFileSync(path.join(root, ".cache/cc-sdd-install.state.json"), `${JSON.stringify({ format: 2, version: "3.1.0", lang: "ja", files: [] })}\n`);
}

/** 次の入力時のフック（user-prompt-submit）を動かす。区画の移行はこのフックの導入が行う */
function runPromptHook(root, tool, env) {
  return spawnSync(process.execPath, [path.join(root, ".agent-hooks/cc-sdd-bootstrap/install-cc-sdd.mjs"), "user-prompt-submit", "--tool", tool], {
    cwd: root,
    encoding: "utf8",
    input: JSON.stringify({ prompt: "確認" }),
    env,
  });
}

/**
 * フックの導入で本物の npx（通信）を呼ばないための偽の npx の環境。
 * 標準文書を cc-sdd 本体の書き出しに見立てて作り直すだけで、区画は導入のフックが書き足す。
 */
function fakeNpxEnv(t, root) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "cli-e2e-npx-"));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bin, "npx"), [
    "#!/bin/sh",
    'case "$*" in',
    "  *--claude-skills*) printf '# 標準の Claude 文書\\n' > CLAUDE.md ;;",
    "  *) printf '# 標準の Codex 文書\\n' > AGENTS.md ;;",
    "esac",
    "",
  ].join("\n"), { mode: 0o755 });
  return { ...isolationOf(root).env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` };
}

/** 出力の中で、指定の書き出しで始まる行（無ければ空文字） */
const lineStarting = (text, prefix) => text.split("\n").find((line) => line.startsWith(prefix)) ?? "";

test("旧い導入先に update を適用すると、feasibility の登録と配置物が外れ、利用者のフックが残り、外したものが表示される。次の入力の導入のフックで区画が目印なしの新しい本文に移る", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  stageStaleInstall(root);

  // 対照: 旧い状態が実際に作られている（登録が 2 件・配置物・旧い区画がある）。無いまま通らないように確かめる
  const claudeSettings = path.join(root, ".claude/settings.json");
  const codexHooks = path.join(root, ".codex/hooks.json");
  assert.equal(hookCommands(claudeSettings).filter((command) => command.includes(FEASIBILITY_COMMAND_MARK)).length, 1);
  assert.equal(hookCommands(codexHooks).filter((command) => command.includes(FEASIBILITY_COMMAND_MARK)).length, 1);
  for (const file of FEASIBILITY_FILES) assert.ok(fs.existsSync(path.join(root, file)), `${file} がありません`);
  assert.ok(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8").includes(OLD_SECTION_BODY));

  const updated = runOrSkip(t, root, ["update"]);
  if (!updated) return;
  assert.equal(updated.status, 0, updated.stderr);

  // 登録: feasibility の項目だけが外れ、利用者のフックは両ツールで残る
  for (const file of [claudeSettings, codexHooks]) {
    const commands = hookCommands(file);
    assert.equal(commands.filter((command) => command.includes(FEASIBILITY_COMMAND_MARK)).length, 0, file);
    assert.ok(commands.includes(USER_HOOK), `${path.relative(root, file)} の利用者のフックが残っていません`);
  }
  assert.equal(readJson(claudeSettings).hooks.UserPromptSubmit.some((group) => group.hooks?.some((hook) => hook.command === USER_HOOK)), true);

  // 配置物: 2 つとも削除され、削除の行に道筋が出る。登録の変更は更新の行（両ツールの設定）に出る
  for (const file of FEASIBILITY_FILES) assert.ok(!fs.existsSync(path.join(root, file)), `${file} が残っています`);
  const deletedLine = lineStarting(updated.stdout, "削除: ");
  for (const file of FEASIBILITY_FILES) assert.ok(deletedLine.includes(file), `削除の行に ${file} がありません: ${deletedLine}`);
  const updatedLine = lineStarting(updated.stdout, "更新: ");
  assert.ok(updatedLine.includes(".claude/settings.json") && updatedLine.includes(".codex/hooks.json"), updatedLine);

  // 区画: update だけでは書き換わらない（対照）。次の入力時のフックが新しい本文へ書き換える
  assert.ok(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8").includes(OLD_SECTION_BODY));
  const hookEnv = fakeNpxEnv(t, root);
  for (const tool of ["claude", "codex"]) {
    const hooked = runPromptHook(root, tool, hookEnv);
    if (hooked.error) {
      t.skip(`子プロセスを起動できません: ${hooked.error.code}`);
      return;
    }
    assert.equal(hooked.status, 0, hooked.stderr);
  }
  const expected = {
    "CLAUDE.md": fs.readFileSync(path.join(root, ".agent-hooks/cc-sdd-bootstrap/agent-section-claude.md"), "utf8"),
    "AGENTS.md": fs.readFileSync(path.join(root, ".agent-hooks/cc-sdd-bootstrap/agent-section-codex.md"), "utf8"),
  };
  for (const [doc, section] of Object.entries(expected)) {
    const heading = doc === "CLAUDE.md" ? "# 標準の Claude 文書" : "# 標準の Codex 文書";
    const text = fs.readFileSync(path.join(root, doc), "utf8");
    // 導入のフックが標準文書を作り直し、空行を 1 つ挟んで目印なしの区画を一つ書き足す
    assert.equal(text, `${heading}\n\n${section}`, `${doc} が新しい区画の形になっていません`);
    assert.ok(!text.includes(SECTION_BEGIN) && !text.includes(SECTION_END), `${doc} に目印が残っています`);
    assert.ok(!text.includes("feasibility"), `${doc} に feasibility が残っています`);
  }

  // 再実行: 差分が無ければ変更は無い
  const repeated = runOrSkip(t, root, ["update"]);
  if (!repeated) return;
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /変更はありません/);
});

test("feasibility の項目が最初から無い導入先でも update は成功し、変更は無く、再実行しても同じ", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  const claudeSettings = path.join(root, ".claude/settings.json");
  const codexHooks = path.join(root, ".codex/hooks.json");
  const before = [claudeSettings, codexHooks].map((file) => fs.readFileSync(file, "utf8"));
  for (const file of [claudeSettings, codexHooks]) assert.equal(hookCommands(file).filter((command) => command.includes(FEASIBILITY_COMMAND_MARK)).length, 0);
  for (const file of FEASIBILITY_FILES) assert.ok(!fs.existsSync(path.join(root, file)));

  for (let pass = 0; pass < 2; pass += 1) {
    const result = runOrSkip(t, root, ["update"]);
    if (!result) return;
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /変更はありません/);
    assert.doesNotMatch(result.stdout, /^削除: /m);
  }
  assert.deepEqual([claudeSettings, codexHooks].map((file) => fs.readFileSync(file, "utf8")), before);
});

// ---- 撤去した仕組みの旧い導入先への更新（slim-phase2 の 4.1。要件 3.7・6.2・7.1〜7.4・7.6） ----

/** 撤去した配置物（作業ブランチの関門 2 ファイル・子のモデルの拒否 2 ファイル） */
const RETIRED_DEPLOY_FILES = [
  ".agent-hooks/cc-sdd-bootstrap/work-branch-gate.mjs",
  ".agent-hooks/cc-sdd-bootstrap/work-branch-gate-rules.mjs",
  ".agent-hooks/cc-sdd-bootstrap/subagent-check.mjs",
  ".agent-hooks/cc-sdd-bootstrap/subagent-roles.mjs",
];
/** 撤去前の Claude 用の定義 12 個（役割 4 × 格 3）。静的な定義として残るのは下の 4 つだけ */
const OLD_CLAUDE_AGENTS = ["implement", "investigate", "review", "debug"]
  .flatMap((role) => ["haiku", "sonnet", "opus"].map((tier) => `cc-sdd-${role}-${tier}.md`));
const STATIC_CLAUDE_AGENTS = ["cc-sdd-implement-haiku.md", "cc-sdd-investigate-haiku.md", "cc-sdd-review-sonnet.md", "cc-sdd-debug-sonnet.md"];
const RETIRED_CLAUDE_AGENTS = OLD_CLAUDE_AGENTS.filter((name) => !STATIC_CLAUDE_AGENTS.includes(name));
const RETIRED_CODEX_AGENT = ".codex/agents/cc_sdd_implement.toml";
const RETIRED_CONFIG = { workflow: { branchGate: false }, subagents: "不正な値" };

/** 撤去前の作業ブランチの関門（3 件）と子のモデルの拒否（1 件）の登録。形は撤去前の catalog と同じ */
function retiredHookGroups(tool) {
  const command = (script, args) => (tool === "claude"
    ? `node "$CLAUDE_PROJECT_DIR/.agent-hooks/cc-sdd-bootstrap/${script}" ${args} --tool claude`
    : `node "$(git rev-parse --show-toplevel)/.agent-hooks/cc-sdd-bootstrap/${script}" ${args} --tool ${tool}`);
  const gate = (args, timeout) => ({ hooks: [{ type: "command", command: command("work-branch-gate.mjs", args), timeout }] });
  const check = (matcher) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: command("subagent-check.mjs", "pre-tool-use"), timeout: 10 }] });
  return [
    ["UserPromptSubmit", gate("user-prompt-submit", 10)],
    ["PreToolUse", gate("pre-tool-use", 10)],
    ["Stop", gate("stop", 15)],
    ["PreToolUse", check(tool === "claude" ? "Agent" : undefined)],
  ];
}

/** 撤去前の導入の状態を作る（登録・配置物・旧い定義・古い設定・利用者のフック） */
function stageRetiredInstall(root) {
  const hookFiles = { claude: path.join(root, ".claude/settings.json"), codex: path.join(root, ".codex/hooks.json") };
  for (const [tool, file] of Object.entries(hookFiles)) {
    const hooks = readJson(file);
    hooks.hooks ??= {};
    for (const [event, group] of retiredHookGroups(tool)) {
      hooks.hooks[event] ??= [];
      hooks.hooks[event].push(group);
    }
    hooks.hooks.UserPromptSubmit.push({ hooks: [{ type: "command", command: USER_HOOK, timeout: 10 }] });
    fs.writeFileSync(file, `${JSON.stringify(hooks, null, 2)}\n`);
  }
  for (const file of RETIRED_DEPLOY_FILES) fs.writeFileSync(path.join(root, file), "console.log(\"旧い配置物\");\n");
  fs.mkdirSync(path.join(root, ".claude/agents"), { recursive: true });
  for (const name of OLD_CLAUDE_AGENTS) fs.writeFileSync(path.join(root, ".claude/agents", name), "旧い定義\n");
  fs.writeFileSync(path.join(root, RETIRED_CODEX_AGENT), "旧い定義\n");
  const config = path.join(root, ".cc-sdd-bootstrap.json");
  fs.writeFileSync(config, `${JSON.stringify({ ...readJson(config), ...RETIRED_CONFIG }, null, 2)}\n`);
}

/** 静的な定義（renderDefinitions）の内容と、導入先の同じパスの内容が一致するか */
const isStaticDefinition = (root, file) => fs.readFileSync(path.join(root, file.path), "utf8") === file.content;

test("撤去した仕組みの旧い導入先に update を適用すると、登録・配置物・旧い定義が外れ、利用者のフックと設定の値が残り、古い設定の案内が出る", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  const staticFiles = renderDefinitions().files;
  const claudeSettings = path.join(root, ".claude/settings.json");
  const codexHooks = path.join(root, ".codex/hooks.json");
  // 撤去前の登録の件数（init の後の件数を基準にする。撤去前のコミットでは init の時点で登録がある）
  const countOf = (file, mark) => hookCommands(file).filter((command) => command.includes(mark)).length;
  const gatesBefore = [claudeSettings, codexHooks].map((file) => countOf(file, "/work-branch-gate.mjs"));
  const checksBefore = [claudeSettings, codexHooks].map((file) => countOf(file, "/subagent-check.mjs"));
  stageRetiredInstall(root);

  // 対照: 旧い状態が実際に作られている（撤去前の登録を追加した分だけ件数が増える）。無いまま通らないように確かめる
  [claudeSettings, codexHooks].forEach((file, index) => {
    assert.equal(countOf(file, "/work-branch-gate.mjs") - gatesBefore[index], 3, file);
    assert.equal(countOf(file, "/subagent-check.mjs") - checksBefore[index], 1, file);
    assert.ok(hookCommands(file).includes(USER_HOOK));
  });
  for (const file of RETIRED_DEPLOY_FILES) assert.ok(fs.existsSync(path.join(root, file)), `${file} がありません`);
  for (const name of OLD_CLAUDE_AGENTS) assert.ok(fs.existsSync(path.join(root, ".claude/agents", name)), `${name} がありません`);
  assert.ok(staticFiles.every((file) => !isStaticDefinition(root, file)), "旧い定義が静的な内容のままです");
  const configPath = path.join(root, ".cc-sdd-bootstrap.json");
  const before = readJson(configPath);
  assert.deepEqual({ workflow: before.workflow, subagents: before.subagents }, RETIRED_CONFIG);

  const updated = runOrSkip(t, root, ["update"]);
  if (!updated) return;
  assert.equal(updated.status, 0, updated.stderr);

  // 登録: 撤去したものだけが両ツールから外れ、導入・kiro-gate・鮮度・利用者のフックは残る
  for (const file of [claudeSettings, codexHooks]) {
    const commands = hookCommands(file).join("\n");
    assert.doesNotMatch(commands, /work-branch-gate\.mjs|subagent-check\.mjs/, path.relative(root, file));
    for (const keep of ["install-cc-sdd.mjs", "kiro-gate.mjs", "freshness.mjs"]) {
      assert.match(commands, new RegExp(keep.replace(".", "\\.")), `${path.relative(root, file)} の ${keep} の登録が残っていません`);
    }
    assert.ok(hookCommands(file).includes(USER_HOOK), `${path.relative(root, file)} の利用者のフックが残っていません`);
  }

  // 配置物と定義: 撤去した 4 つの配置物・旧い 8 つの定義は削除され、削除の行に道筋が出る
  const deletedLine = lineStarting(updated.stdout, "削除: ");
  for (const file of RETIRED_DEPLOY_FILES) {
    assert.ok(!fs.existsSync(path.join(root, file)), `${file} が残っています`);
    assert.ok(deletedLine.includes(file), `削除の行に ${file} がありません: ${deletedLine}`);
  }
  for (const name of RETIRED_CLAUDE_AGENTS) {
    assert.ok(!fs.existsSync(path.join(root, ".claude/agents", name)), `${name} が残っています`);
    assert.ok(deletedLine.includes(`.claude/agents/${name}`), `削除の行に ${name} がありません: ${deletedLine}`);
  }
  // 残る 4 つ（Claude）と Codex の定義は、静的な定義の内容になる
  const remaining = fs.readdirSync(path.join(root, ".claude/agents")).filter((name) => name.startsWith("cc-sdd-")).sort();
  assert.deepEqual(remaining, [...STATIC_CLAUDE_AGENTS].sort());
  for (const file of staticFiles) assert.ok(isStaticDefinition(root, file), `${file.path} が静的な内容になっていません`);

  // 設定: 値は変わらず、古いキーの案内に両方のキー名が出る。更新の行に両ツールの設定ファイルが出る
  const after = readJson(configPath);
  assert.deepEqual({ workflow: after.workflow, subagents: after.subagents }, RETIRED_CONFIG);
  assert.match(updated.stdout, /不要になった設定のキーが残っています: workflow・subagents。/);
  const updatedLine = lineStarting(updated.stdout, "更新: ");
  assert.ok(updatedLine.includes(".claude/settings.json") && updatedLine.includes(".codex/hooks.json"), updatedLine);

  // 再実行: 差分が無く、古いキーの案内だけが残る
  const repeated = runOrSkip(t, root, ["update"]);
  if (!repeated) return;
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /変更はありません/);
  assert.match(repeated.stdout, /不要になった設定のキーが残っています: workflow・subagents。/);
  assert.doesNotMatch(repeated.stdout, /^削除: /m);
});

test("撤去対象が最初から無い導入先でも update は成功し、変更は無く、再実行しても同じで、古いキーの案内は出ない", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  const files = [".claude/settings.json", ".codex/hooks.json", ".cc-sdd-bootstrap.json", ...OLD_CLAUDE_AGENTS.map((name) => `.claude/agents/${name}`)]
    .filter((file) => fs.existsSync(path.join(root, file)));
  const before = files.map((file) => fs.readFileSync(path.join(root, file), "utf8"));
  for (const file of RETIRED_DEPLOY_FILES) assert.ok(!fs.existsSync(path.join(root, file)));

  for (let pass = 0; pass < 2; pass += 1) {
    const result = runOrSkip(t, root, ["update"]);
    if (!result) return;
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /変更はありません/);
    assert.doesNotMatch(result.stdout, /不要になった設定のキー/);
    assert.doesNotMatch(result.stdout, /^(削除|更新): /m);
  }
  assert.deepEqual(files.map((file) => fs.readFileSync(path.join(root, file), "utf8")), before);
});

// ---- 委任の関門（delegate-gate）の登録と配置（slim-phase3 の 3.1。要件 4.2・7.1〜7.3・7.5） ----

const DELEGATE_GATE_MARK = "/.agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs";

/** Claude の PreToolUse に載る関門の項目（matcher・command・timeout の 3 つ）を数える */
function delegateGateEntries(file, event = "PreToolUse") {
  const groups = readJson(file).hooks?.[event] ?? [];
  return groups.flatMap((group) => (group.hooks ?? [])
    .filter((hook) => (hook.command ?? "").includes(DELEGATE_GATE_MARK))
    .map((hook) => ({ matcher: group.matcher, command: hook.command, timeout: hook.timeout })));
}

test("一時の git リポジトリで init すると関門が Claude の PreToolUse（Agent|Task）に 1 件だけ登録され、Codex には無く、2 ファイルが配置される（3.1）", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  const entries = delegateGateEntries(path.join(root, ".claude/settings.json"));
  assert.deepEqual(entries, [{
    matcher: "Agent|Task|SendMessage",
    command: `node "$CLAUDE_PROJECT_DIR/.agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs" pre-tool-use --tool claude`,
    timeout: 10,
  }]);
  assert.deepEqual(delegateGateEntries(path.join(root, ".claude/settings.json"), "PostToolUse"), [{
    matcher: "Agent|Task",
    command: `node "$CLAUDE_PROJECT_DIR/.agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs" post-tool-use --tool claude`,
    timeout: 10,
  }]);
  assert.equal(hookCommands(path.join(root, ".codex/hooks.json")).some((command) => command.includes(DELEGATE_GATE_MARK)), false);
  const deploy = path.join(root, ".agent-hooks/cc-sdd-bootstrap");
  for (const name of ["delegate-gate.mjs", "delegate-gate-rules.mjs"]) {
    assert.ok(fs.existsSync(path.join(deploy, name)), `${name} がありません`);
  }
  const record = readJson(path.join(deploy, "install-record.json"));
  for (const name of ["delegate-gate.mjs", "delegate-gate-rules.mjs"]) {
    const key = `${DEPLOY_DIR}/${name}`;
    assert.ok(Object.keys(record.files).includes(key), `記録の files に ${key} がありません`);
    // 指紋は配置された内容から導入コマンドと同じ関数で求めた値と一致する
    assert.equal(record.files[key], fingerprint(fs.readFileSync(path.join(deploy, name))), `${key} の指紋`);
  }
});

/** 旧版の導入の状態を作る: 関門の登録だけを外し（利用者のフックは残す）、配置物 2 件と記録の 2 件を外す */
function stageWithoutDelegateGate(root) {
  const claudeSettings = path.join(root, ".claude/settings.json");
  const hooks = readJson(claudeSettings);
  hooks.hooks.PreToolUse = (hooks.hooks.PreToolUse ?? [])
    .filter((group) => !(group.hooks ?? []).some((hook) => (hook.command ?? "").includes(DELEGATE_GATE_MARK)));
  hooks.hooks.PostToolUse = (hooks.hooks.PostToolUse ?? [])
    .filter((group) => !(group.hooks ?? []).some((hook) => (hook.command ?? "").includes(DELEGATE_GATE_MARK)));
  fs.writeFileSync(claudeSettings, `${JSON.stringify(hooks, null, 2)}\n`);
  const deploy = path.join(root, DEPLOY_DIR);
  const names = ["delegate-gate.mjs", "delegate-gate-rules.mjs"];
  for (const name of names) fs.rmSync(path.join(deploy, name));
  const recordPath = path.join(deploy, "install-record.json");
  const record = readJson(recordPath);
  for (const name of names) delete record.files[`${DEPLOY_DIR}/${name}`];
  fs.writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
}

test("旧版の導入先に update すると、関門の登録が 1 件戻り、利用者のフックが残り、2 ファイルが配布元と同じ内容で書かれ、記録の指紋と一致する。再実行しても重複しない（3.1・7.1〜7.3）", (t) => {
  const root = temporary(t);
  const initialized = runOrSkip(t, root, ["init"]);
  if (!initialized) return;
  assert.equal(initialized.status, 0, initialized.stderr);
  const claudeSettings = path.join(root, ".claude/settings.json");
  const claude = readJson(claudeSettings);
  claude.hooks.PreToolUse ??= [];
  claude.hooks.PreToolUse.push({ matcher: "Bash", hooks: [{ type: "command", command: USER_HOOK, timeout: 10 }] });
  fs.writeFileSync(claudeSettings, `${JSON.stringify(claude, null, 2)}\n`);
  stageWithoutDelegateGate(root);
  // 対照: 旧版の状態が作られている（関門の登録・配置物・記録の項目が無い）
  assert.equal(delegateGateEntries(claudeSettings).length, 0);
  assert.equal(delegateGateEntries(claudeSettings, "PostToolUse").length, 0);
  assert.ok(!fs.existsSync(path.join(root, DEPLOY_DIR, "delegate-gate.mjs")));

  const updated = runOrSkip(t, root, ["update"]);
  if (!updated) return;
  assert.equal(updated.status, 0, updated.stderr);
  // (a) 登録がちょうど 1 件戻り、利用者のフックが残る
  assert.deepEqual(delegateGateEntries(claudeSettings), [{
    matcher: "Agent|Task|SendMessage",
    command: `node "$CLAUDE_PROJECT_DIR/.agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs" pre-tool-use --tool claude`,
    timeout: 10,
  }]);
  assert.deepEqual(delegateGateEntries(claudeSettings, "PostToolUse"), [{
    matcher: "Agent|Task",
    command: `node "$CLAUDE_PROJECT_DIR/.agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs" post-tool-use --tool claude`,
    timeout: 10,
  }]);
  assert.ok(hookCommands(claudeSettings).includes(USER_HOOK), "利用者のフックが残っていません");
  // (b) 2 ファイルが配布元（配布物のファイル）と同じ内容で書かれる
  const deploy = path.join(root, DEPLOY_DIR);
  const record = readJson(path.join(deploy, "install-record.json"));
  for (const name of ["delegate-gate.mjs", "delegate-gate-rules.mjs"]) {
    const deployed = fs.readFileSync(path.join(deploy, name));
    assert.ok(deployed.equals(fs.readFileSync(path.join(packageRoot, DEPLOY_DIR, name))), `${name} が配布元と一致しません`);
    // (c) 記録の files に 2 件が載り、指紋は配置された内容と一致する（2）
    const key = `${DEPLOY_DIR}/${name}`;
    assert.ok(Object.keys(record.files).includes(key), `記録の files に ${key} がありません`);
    assert.equal(record.files[key], fingerprint(deployed), `${key} の指紋`);
  }

  const repeated = runOrSkip(t, root, ["update"]);
  if (!repeated) return;
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.equal(delegateGateEntries(claudeSettings).length, 1, "2 回目の update 後の関門の件数");
  assert.equal(delegateGateEntries(claudeSettings, "PostToolUse").length, 1, "2 回目の update 後の記録の登録の件数");
  assert.ok(hookCommands(claudeSettings).includes(USER_HOOK), "2 回目の update で利用者のフックが消えました");
});
