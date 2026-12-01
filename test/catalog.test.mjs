import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { catalog, DEPLOY_DIR, CONFIG_PATH, CLAUDE_SETTINGS_PATH, CODEX_HOOKS_PATH, AGENT_SECTION_FILES, AGENT_DOCS } from "../lib/catalog.mjs";
import { renderDefinitions } from "../lib/agent-definitions.mjs";
import pkg from "../package.json" with { type: "json" };

// 撤去したスクリプト（作業ブランチの関門・子のモデルの拒否・旧い役割表）。登録にも配置にも残らないことを確かめる
const RETIRED_SCRIPTS = ["work-branch-gate.mjs", "work-branch-gate-rules.mjs", "subagent-check.mjs", "subagent-roles.mjs"];

function excludedBy(line, file) {
  const source = line.replace(/^\//, "").replace(/\/$/, "").split("*")
    .map((part) => part.split(".").join("\\."))
    .join("[^/]*");
  return new RegExp("^" + source + "(?:/.*)?$").test(file);
}

test("カタログの配置ファイルが存在し、配布範囲に含まれる", () => {
  for (const file of catalog.files) {
    assert.ok(file.path.startsWith(`${DEPLOY_DIR}/`));
    assert.ok(fs.existsSync(path.resolve(file.path)), file.path);
    assert.ok(pkg.files.includes(file.path), file.path);
  }
  assert.equal(catalog.files.some((file) => file.path.includes("/skills/")), false);
});

test("カタログには記録や旧形式のファイル指定がない", () => {
  for (const file of catalog.files) assert.deepEqual(Object.keys(file), ["path"]);
});

test("区画の文章は導入・手順書・独自の決まりを案内する", () => {
  assert.ok(catalog.gitignore.includes("/CLAUDE.md"));
  assert.ok(catalog.gitignore.includes("/AGENTS.md"));
  for (const tool of ["claude", "codex"]) {
    const section = catalog.agentSections.map((item) => item[tool]).join("\n");
    assert.match(section, /\.kiro\/steering/);
    assert.ok(AGENT_SECTION_FILES[tool].startsWith(`${DEPLOY_DIR}/`));
  }
  assert.deepEqual([CONFIG_PATH, CLAUDE_SETTINGS_PATH, CODEX_HOOKS_PATH].length, 3);
});

test("配置ファイルの道筋は配置先の通常ファイルで、上位移動を含まない", () => {
  for (const file of catalog.files) {
    assert.ok(file.path.startsWith(DEPLOY_DIR + "/"), file.path);
    assert.ok(!file.path.split("/").includes(".."), file.path);
    assert.ok(fs.statSync(path.resolve(file.path)).isFile(), file.path);
  }
});

test("配置物は lib/ を読み込まない", () => {
  for (const file of catalog.files) {
    const source = fs.readFileSync(path.resolve(file.path), "utf8");
    assert.ok(!/(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'][^"']*\blib\//.test(source), file.path);
  }
});

test("新しいフックと除外行が設計どおりで、共有物や設定を除外しない", () => {
  const installHooks = [
    { tools: ["claude"], event: "SessionStart", script: "install-cc-sdd.mjs", args: ["session-start", "--tool", "claude"], timeout: 30 },
    { tools: ["codex"], event: "SessionStart", script: "install-cc-sdd.mjs", args: ["session-start", "--tool", "codex"], timeout: 30 },
    { tools: ["claude"], event: "UserPromptSubmit", script: "install-cc-sdd.mjs", args: ["user-prompt-submit", "--tool", "claude"], timeout: 600 },
    { tools: ["codex"], event: "UserPromptSubmit", script: "install-cc-sdd.mjs", args: ["user-prompt-submit", "--tool", "codex"], timeout: 600 },
  ];
  assert.deepEqual(catalog.hooks.slice(0, installHooks.length), installHooks);
  const gateHooks = catalog.hooks.filter((hook) => hook.script === "kiro-gate.mjs");
  assert.deepEqual(gateHooks, ["claude", "codex"].flatMap((tool) => [
    { tools: [tool], event: "SessionStart", script: "kiro-gate.mjs", args: ["session-start", "--tool", tool], timeout: 10 },
    { tools: [tool], event: "UserPromptSubmit", script: "kiro-gate.mjs", args: ["user-prompt-submit", "--tool", tool], timeout: 10 },
    { tools: [tool], event: "PreToolUse", script: "kiro-gate.mjs", args: ["pre-tool-use", "--tool", tool], timeout: 10 },
    { tools: [tool], event: "PostToolUse", script: "kiro-gate.mjs", args: ["post-tool-use", "--tool", tool], timeout: 10 },
    { tools: [tool], event: "Stop", script: "kiro-gate.mjs", args: ["stop", "--tool", tool], timeout: 10 },
  ]));
  assert.ok(catalog.hooks.findIndex((hook) => hook.script === "kiro-gate.mjs" && hook.event === "UserPromptSubmit") >
    catalog.hooks.findIndex((hook) => hook.script === "install-cc-sdd.mjs" && hook.event === "UserPromptSubmit"));
  assert.deepEqual(catalog.gitignore, [
    ".claude/skills/kiro-*/", ".agents/skills/kiro-*/", ".kiro/settings/", "/CLAUDE.md", "/AGENTS.md", "/.cache/",
  ]);
  const protectedPaths = [
    CONFIG_PATH, ...catalog.files.map((file) => file.path), CLAUDE_SETTINGS_PATH, CODEX_HOOKS_PATH,
    ".kiro/specs/installer-core/requirements.md", ".kiro/steering/product.md",
  ];
  for (const line of catalog.gitignore) {
    for (const file of protectedPaths) {
      assert.ok(!excludedBy(line, file), line + " -> " + file);
    }
  }
  for (const file of [".claude/skills/kiro-x/SKILL.md", ".agents/skills/kiro-x/SKILL.md", ".kiro/settings/config.json", "CLAUDE.md", "AGENTS.md", ".cache/cc-sdd-install.failed"]) {
    assert.ok(catalog.gitignore.some((line) => excludedBy(line, file)), file);
  }
  for (const file of [".claude/skills/my-skill/SKILL.md", ".agents/skills/my-skill/SKILL.md", ".kiro/specs/x.md", ".kiro/steering/product.md", ".claude/settings.json", ".codex/hooks.json"]) {
    assert.ok(!catalog.gitignore.some((line) => excludedBy(line, file)), file);
  }
});

test("kiro-skills の節は、一覧に載らないスキルの読み方と、依頼の種類とスキルの対応を持つ（2.1）", () => {
  const section = catalog.agentSections.find((item) => item.id === "kiro-skills");
  assert.ok(section, "kiro-skills の節が無い");
  const skills = ["kiro-discovery", "kiro-spec-status", "kiro-validate-gap", "kiro-validate-design", "kiro-validate-impl", "kiro-steering", "kiro-verify-completion"];
  for (const tool of ["claude", "codex"]) {
    const body = section[tool];
    assert.ok(body.includes("SKILL.md"), `${tool}: SKILL.md`);
    for (const skill of skills) assert.ok(body.includes(skill), `${tool}: ${skill}`);
  }
  assert.ok(section.claude.includes(".claude/skills/"));
  assert.ok(section.codex.includes(".agents/skills/"));
  assert.ok(section.claude.includes("/kiro-"));
  assert.ok(section.codex.includes("$kiro-"));
});

test("kiro-gate の配置物が package.json の配布範囲にも含まれる", () => {
  for (const name of ["kiro-gate.mjs", "kiro-gate-rules.mjs"]) {
    const file = `${DEPLOY_DIR}/${name}`;
    assert.ok(catalog.files.some((entry) => entry.path === file));
    assert.ok(pkg.files.includes(file));
  }
});

test("運用区画に標準文書の見出しを複製せず、道筋と目印がそろう", () => {
  assert.deepEqual(AGENT_DOCS, { claude: "CLAUDE.md", codex: "AGENTS.md" });
  assert.equal(AGENT_SECTION_FILES.claude, DEPLOY_DIR + "/agent-section-claude.md");
  assert.equal(AGENT_SECTION_FILES.codex, DEPLOY_DIR + "/agent-section-codex.md");
  assert.ok(catalog.agentSections.length > 0);
  for (const item of catalog.agentSections) {
    for (const body of [item.claude, item.codex]) {
      assert.ok(!body.includes("# Agentic SDLC and Spec-Driven Development"));
      assert.ok(!body.includes("## cc-sdd の標準の決まり"));
    }
  }
});

test("subagent-delegation のスクリプトが配置・配る範囲に入り、静的な定義が生成される（3.1）", () => {
  const file = `${DEPLOY_DIR}/delegate.mjs`;
  assert.ok(catalog.files.some((item) => item.path === file), file);
  assert.ok(pkg.files.includes(file), file);
  const generated = catalog.generated.find((item) => item.id === "subagent-definitions");
  assert.deepEqual(generated.owns, [".claude/agents/cc-sdd-*.md", ".codex/agents/cc_sdd_*.toml"]);
  const rendered = generated.render();
  assert.deepEqual(rendered.files.filter((file) => file.path.startsWith(".claude/agents/")).map((file) => file.path).sort(), [
    ".claude/agents/cc-sdd-debug-sonnet.md",
    ".claude/agents/cc-sdd-implement-haiku.md",
    ".claude/agents/cc-sdd-investigate-haiku.md",
    ".claude/agents/cc-sdd-review-sonnet.md",
  ]);
  assert.deepEqual(rendered.files.filter((file) => file.path.startsWith(".codex/agents/")).map((file) => file.path), [".codex/agents/cc_sdd_implement.toml"]);
});

test("生成される定義は静的な定義と同じ内容で、設定の子の上限に依らない（3.1）", () => {
  const generated = catalog.generated.find((item) => item.id === "subagent-definitions");
  assert.deepEqual(generated.render(), renderDefinitions());
  assert.deepEqual(generated.render({ subagents: { maxModel: { claude: "sonnet" } } }), renderDefinitions());
});

test("subagent-check と旧い役割表の部品は、フックの登録・配置一覧・配る範囲のいずれにも無い（3.1）", () => {
  for (const name of RETIRED_SCRIPTS) {
    assert.equal(catalog.hooks.some((hook) => hook.script === name), false, name);
    assert.equal(catalog.files.some((item) => item.path === `${DEPLOY_DIR}/${name}`), false, name);
    assert.equal(pkg.files.includes(`${DEPLOY_DIR}/${name}`), false, name);
  }
});

test("承認の記録の 2 ファイルが配置一覧と配る範囲に登録される", () => {
  for (const name of ["codex-trust.mjs", "codex-trust-rules.mjs"]) {
    const file = `${DEPLOY_DIR}/${name}`;
    assert.ok(catalog.files.some((item) => item.path === file), file);
    assert.ok(pkg.files.includes(file), file);
  }
});

test("subagent-delegation の節は、別の提供元の入口・役割・指示のファイルの置き場を含み、起動の書き方がツール間で入れ替わらない（3.1・3.2）", () => {
  const section = catalog.agentSections.find((item) => item.id === "subagent-delegation");
  assert.ok(section, "subagent-delegation の節が無い");
  for (const tool of ["claude", "codex"]) {
    const body = section[tool];
    for (const keyword of ["delegate.mjs", "--role", "--instructions", "~/.cache/cc-sdd-bootstrap-scratch/"]) {
      assert.ok(body.includes(keyword), `${tool}: ${keyword}`);
    }
  }
  // Claude 用は組み込みの定義の名前で起動し、Codex 用は cc_sdd_implement で起動する
  for (const name of ["cc-sdd-implement-haiku", "cc-sdd-investigate-haiku", "cc-sdd-review-sonnet", "cc-sdd-debug-sonnet"]) {
    assert.ok(section.claude.includes(name), `claude: ${name}`);
    assert.doesNotMatch(section.codex, new RegExp(name), `codex に Claude 用の名前が混ざっている: ${name}`);
  }
  assert.ok(section.claude.includes("subagent_type"));
  assert.doesNotMatch(section.claude, /\bagent_type\b/);
  assert.ok(section.codex.includes("cc_sdd_implement"));
  assert.ok(section.codex.includes("agent_type"));
  assert.ok(section.codex.includes("fork_turns"));
  assert.doesNotMatch(section.codex, /subagent_type/);
});

test("subagent-delegation の節は役割表・旧い引数・推論量の選び方を含まない（3.2）", () => {
  for (const tool of ["claude", "codex"]) {
    const body = catalog.agentSections.find((item) => item.id === "subagent-delegation")[tool];
    assert.doesNotMatch(body, /^\|\s*Orchestrator\s*\|/m, `${tool}: 役割表`);
    for (const word of ["--resolve-model", "--orchestrator-model", "tier", "Tier"]) {
      assert.equal(body.includes(word), false, `${tool}: ${word}`);
    }
  }
});

test("作業ブランチの関門は登録・配置・配る範囲のいずれにも無い（3.1）", () => {
  for (const tool of ["claude", "codex"]) {
    assert.deepEqual(catalog.hooks.filter((hook) => hook.script === "work-branch-gate.mjs" && hook.tools.includes(tool)), [], tool);
  }
  for (const name of ["work-branch-gate.mjs", "work-branch-gate-rules.mjs"]) {
    const file = `${DEPLOY_DIR}/${name}`;
    assert.equal(catalog.files.some((entry) => entry.path === file), false, file);
    assert.equal(pkg.files.includes(file), false, file);
  }
});

test("feasibility のフック登録・配るファイル・package.json の配布範囲のいずれにも無い（4.1・4.3・4.4）", () => {
  for (const tool of ["claude", "codex"]) {
    const gate = catalog.hooks.filter((hook) => hook.script === "feasibility-gate.mjs" && hook.tools.includes(tool));
    assert.deepEqual(gate, [], tool);
  }
  for (const name of ["feasibility-gate.mjs", "feasibility-gate-rules.mjs"]) {
    const file = `${DEPLOY_DIR}/${name}`;
    assert.equal(catalog.files.some((entry) => entry.path === file), false, file);
    assert.equal(pkg.files.includes(file), false, file);
  }
});

test("セッション開始の入口と純粋部品が配置物と配る範囲に入り、記録ファイルは入らない（1.6）", () => {
  const paths = catalog.files.map((file) => file.path);
  assert.ok(paths.includes(`${DEPLOY_DIR}/freshness.mjs`));
  assert.ok(paths.includes(`${DEPLOY_DIR}/freshness-rules.mjs`));
  assert.ok(!paths.some((file) => file.endsWith("install-record.json")));
  assert.ok(pkg.files.includes(`${DEPLOY_DIR}/freshness.mjs`));
  assert.ok(pkg.files.includes(`${DEPLOY_DIR}/freshness-rules.mjs`));
  assert.ok(!pkg.files.some((file) => file.endsWith("install-record.json")));
});

test("freshness のフックは両ツールの SessionStart にだけ、timeout 10 で登録される（1.6）", () => {
  const freshness = catalog.hooks.filter((hook) => hook.script === "freshness.mjs");
  assert.deepEqual(freshness, ["claude", "codex"].map((tool) => ({
    tools: [tool], event: "SessionStart", script: "freshness.mjs", args: ["session-start", "--tool", tool], timeout: 10,
  })));
  assert.ok(freshness.every((hook) => hook.event === "SessionStart"));
});


// 区画の本文（目印の行を除く）。plan.mjs の renderAgentSection と同じ要領で、ツールごとに節を結合する
function renderBody(tool) {
  return catalog.agentSections.map((section) => section[tool]).filter(Boolean).join("\n\n");
}

test("区画の本文は英語で、日本語の文字を含まない（1.1）", () => {
  for (const tool of ["claude", "codex"]) {
    assert.doesNotMatch(renderBody(tool), /[　-ヿ㐀-鿿＀-￯]/, tool);
  }
});

test("区画の本文は空行を除いて 20 行以下（3.4・5.5）", () => {
  for (const tool of ["claude", "codex"]) {
    const lines = renderBody(tool).split("\n").filter((line) => line.trim() !== "");
    assert.ok(lines.length <= 20, `${tool}: ${lines.length} 行`);
  }
});

test("subagent-delegation の節は空行を除いて 8 行以下（5.5）", () => {
  const section = catalog.agentSections.find((item) => item.id === "subagent-delegation");
  assert.ok(section, "subagent-delegation の節が無い");
  for (const tool of ["claude", "codex"]) {
    const lines = section[tool].split("\n").filter((line) => line.trim() !== "");
    assert.ok(lines.length <= 8, `${tool}: ${lines.length} 行`);
  }
});

test("steering の案内は区画の中で 1 回だけ出る（2.2）", () => {
  for (const tool of ["claude", "codex"]) {
    const count = renderBody(tool).split(".kiro/steering/").length - 1;
    assert.equal(count, 1, `${tool}: ${count} 回`);
  }
});

// 両ツールの本文の差のうち、許される部分を正規化する（スキルの呼び方 `$`→`/`、スキルの置き場、--from の値、起動の欄の名前）
// 起動の欄の名前（Claude の subagent_type・Codex の agent_type）は、どちらも同じ記号に置き換えて比べる
function normalizeCommon(text) {
  return text
    .replace(/\$kiro-/g, "/kiro-")
    .replace(/\.agents\/skills/g, ".claude/skills")
    .replace(/--from (?:claude|codex)/g, "--from <TOOL>")
    .replace(/(?:subagent|agent)_type/g, "<AGENT_FIELD>");
}

// subagent-delegation の節の起動行の固定文。2.2 の英語の本文は、ツールごとにこの文をそのまま 1 行ずつ書く約束とする
// 比べるときは、この固定文の行をプレースホルダーに置き換えて行の位置を保つ（追記・位置の移動は不一致になる）
const LAUNCH_LINE = {
  claude: "- Launch (Claude): use the Agent tool with `subagent_type` `cc-sdd-implement-haiku` for implementation and fixes; if the other provider is unavailable, use `cc-sdd-investigate-haiku`, `cc-sdd-review-sonnet`, or `cc-sdd-debug-sonnet` for investigation, review, and debugging.",
  codex: "- Launch (Codex): use `cc_sdd_implement` as `agent_type` for implementation and fixes and set `fork_turns` to `none`; if the other provider is unavailable, do investigation, review, and debugging yourself.",
};
const LAUNCH_PLACEHOLDER = "<LAUNCH_LINE>";

// 行を、前後の空白を除いて並べる。固定文と完全一致する行は数えたうえでプレースホルダーに置き換え、それ以外の行は許される差だけを正規化する
function splitDelegationLines(text, tool) {
  const launch = LAUNCH_LINE[tool];
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return {
    launchCount: lines.filter((line) => line === launch).length,
    lines: lines.map((line) => (line === launch ? LAUNCH_PLACEHOLDER : normalizeCommon(line))),
  };
}

// 節の両ツールの差を調べる。一致なら null、不一致なら理由の文字列を返す
// 起動行の固定文はちょうど 1 行ある必要があり、残りの行は並び・重複を含めて完全一致を比べる
function delegationMismatch(claudeText, codexText) {
  const claude = splitDelegationLines(claudeText, "claude");
  const codex = splitDelegationLines(codexText, "codex");
  if (claude.launchCount !== 1) {
    return `claude の起動行の固定文が ${claude.launchCount} 行（ちょうど 1 行必要）`;
  }
  if (codex.launchCount !== 1) {
    return `codex の起動行の固定文が ${codex.launchCount} 行（ちょうど 1 行必要）`;
  }
  if (JSON.stringify(claude.lines) !== JSON.stringify(codex.lines)) {
    return "共通の行の内容・並び・重複、または起動行の位置が違う";
  }
  return null;
}

test("Claude 用と Codex 用は、許される差を正規化すると同じ内容になる（1.2）", () => {
  for (const id of ["bootstrap-intro", "kiro-skills"]) {
    const section = catalog.agentSections.find((item) => item.id === id);
    assert.ok(section, `${id} の節が無い`);
    assert.equal(normalizeCommon(section.codex), normalizeCommon(section.claude), id);
  }
});

test("subagent-delegation の節は、ツール固有の行を除き、共通の行の並び・重複まで両ツールで一致する（1.2）", () => {
  const section = catalog.agentSections.find((item) => item.id === "subagent-delegation");
  assert.ok(section, "subagent-delegation の節が無い");
  assert.equal(delegationMismatch(section.claude, section.codex), null);
});

test("行の比較の検出力: 同じ内容は一致し、共通の行の変更・重複、起動行の追記・位置の移動・重複・欠落は不一致になる（1.2）", () => {
  const claudeLaunch = LAUNCH_LINE.claude;
  const codexLaunch = LAUNCH_LINE.codex;
  const base = ["- 共通の行 A", "- 共通の行 B"];
  // 同じ内容（起動行の固定文と --from の値だけが違う）は一致する
  assert.equal(delegationMismatch([...base, "- --from claude の例", claudeLaunch].join("\n"), [...base, "- --from codex の例", codexLaunch].join("\n")), null, "同じ内容");
  // (a) 片方の共通の行を変える
  assert.notEqual(delegationMismatch([...base, claudeLaunch].join("\n"), ["- 共通の行 A", "- 共通の行 B 変更", codexLaunch].join("\n")), null, "(a) 共通の行の変更");
  // (b) 片方だけ共通の行を重複させる
  assert.notEqual(delegationMismatch([...base, claudeLaunch].join("\n"), ["- 共通の行 A", "- 共通の行 A", "- 共通の行 B", codexLaunch].join("\n")), null, "(b) 共通の行の重複");
  // (c) 起動行の固定文に片側だけ共通の指示を追記する。固定文と完全一致しないため数えられず、不一致になる
  assert.notEqual(delegationMismatch([...base, `${claudeLaunch} 書き込みは 1 つずつ行う`].join("\n"), [...base, codexLaunch].join("\n")), null, "(c) 固定文の行への片側だけの追記");
  // (c) 同じ指示を両方に別の行として書けば一致する
  assert.equal(delegationMismatch([...base, "- 書き込みは 1 つずつ行う", claudeLaunch].join("\n"), [...base, "- 書き込みは 1 つずつ行う", codexLaunch].join("\n")), null, "(c) 両方に別の行として書けば一致");
  // (d) 起動行を別の位置へ動かす
  assert.notEqual(delegationMismatch([claudeLaunch, ...base].join("\n"), [...base, codexLaunch].join("\n")), null, "(d) 起動行の位置の移動");
  // (e) 起動行の固定文が 2 行になる
  assert.notEqual(delegationMismatch([...base, claudeLaunch, claudeLaunch].join("\n"), [...base, codexLaunch].join("\n")), null, "(e) 起動行の重複");
  // (f) 起動行の固定文が無い
  assert.notEqual(delegationMismatch([...base, claudeLaunch].join("\n"), base.join("\n")), null, "(f) 起動行の欠落");
  // 起動行以外の行を片方だけ増やすと、行の内容の違いとして不一致になる
  assert.notEqual(delegationMismatch([...base, claudeLaunch, "- Launch (Claude) 追加の行"].join("\n"), [...base, codexLaunch].join("\n")), null, "起動行の接頭辞付きの追加行");
});

// 区画に書いてはならない趣旨の文。大文字小文字を区別せず、言い回しの違いも検出する
const FORBIDDEN_PATTERNS = [
  /feasibility/i,
  /PoC/i,
  /hooks?\b[^.\n]*\b(?:not run|do not run|may not|fail|unavailable|not trusted|disabled)/i,
  /hooks?\s+(?:are\s+not|is\s+not|do\s+not|does\s+not|don'?t|doesn'?t|cannot|can'?t|are\s+(?:disabled|inactive|unavailable))/i,
  /without\s+(?:the\s+)?hooks?/i,
];

function isForbidden(text) {
  return FORBIDDEN_PATTERNS.some((pattern) => pattern.test(text));
}

test("feasibility・PoC・フックが動かない趣旨の文を含まない（2.2・4.2）", () => {
  for (const tool of ["claude", "codex"]) {
    const body = renderBody(tool);
    for (const pattern of FORBIDDEN_PATTERNS) assert.doesNotMatch(body, pattern, `${tool}: ${pattern}`);
  }
});

test("禁止文の検出器は言い換え・大文字小文字の違いを検出し、無関係な文は検出しない（2.2・4.2）", () => {
  for (const sample of ["feasibility", "Feasibility Review", "PoC", "poc", "hooks may not run", "when hooks fail", "hooks are not active", "without hooks"]) {
    assert.equal(isForbidden(sample), true, sample);
  }
  for (const sample of ["Run kiro-spec-status when the skill is not listed.", "Read the SKILL.md directly."]) {
    assert.equal(isForbidden(sample), false, sample);
  }
});

test("区画の節は新しい 3 つだけになり、旧い節の内容（承認の長い説明・作業ブランチの設定名）を含まない（2.2）", () => {
  assert.deepEqual(catalog.agentSections.map((section) => section.id), ["bootstrap-intro", "kiro-skills", "subagent-delegation"]);
  for (const tool of ["claude", "codex"]) {
    const body = renderBody(tool);
    for (const phrase of ["Hooks need review", "workflow.branchGate", "workflow.prAfterValidate"]) {
      assert.equal(body.includes(phrase), false, `${tool}: ${phrase}`);
    }
  }
});

test("区画の本文は特定の別の仕組みの名前と宣言ファイル名を含まない（6.5）", () => {
  for (const tool of ["claude", "codex"]) {
    assert.doesNotMatch(renderBody(tool), /brw|branch-release-workflow|release-workflow|宣言/i, tool);
  }
});

// ---- 区画の目印と「編集しない」案内の撤去（slim-phase3 1.1。要件 2.1〜2.3・3.2） ----

// 区画の目印の行（開始・終了）。行の頭で始まるものを検出する
const SECTION_MARKER_LINE = /^<!-- cc-sdd-bootstrap:(?:begin|end)/m;
// 撤去した「編集しない」案内の 2 文（ツールに依らず同じ文）
const RETIRED_INTRO_SENTENCES = [
  "This section is written by cc-sdd-bootstrap installs. Do not edit it directly.",
  `Do not edit \`${DEPLOY_DIR}/\` directly either. Change it by running the install command again, and review the changes with git.`,
];

test("区画の本文は目印の行（開始・終了）を含まない（2.1）", () => {
  for (const tool of ["claude", "codex"]) {
    assert.doesNotMatch(renderBody(tool), SECTION_MARKER_LINE, tool);
  }
});

test("区画の最初の節は「作業の前に steering を読む」の 1 文だけで、編集しない案内の 2 文を含まない（2.2）", () => {
  const intro = catalog.agentSections.find((item) => item.id === "bootstrap-intro");
  assert.ok(intro, "bootstrap-intro の節が無い");
  for (const tool of ["claude", "codex"]) {
    assert.equal(intro[tool], "Before starting work, read the project rules in `.kiro/steering/` (`product.md`, `tech.md`, `structure.md`, and any project documents).", tool);
    for (const sentence of RETIRED_INTRO_SENTENCES) {
      assert.equal(renderBody(tool).includes(sentence), false, `${tool}: ${sentence}`);
    }
  }
});

// 変更前の本文の SHA-256（slim-phase3 1.1 の着手時点）。この 2 つの節は 1 文字も変えない
const BASELINE_SECTION_SHA256 = {
  "kiro-skills": {
    claude: "256ffffaa1b01782695ccd1626622a47620111b834570a3a5897fa277733c756",
    codex: "30aa3117193cf631fbb5ca3a930ad494dabc6af4b4f8094bc56d6e2e56537800",
  },
  "subagent-delegation": {
    claude: "c1b8e5d56b5cb67ba9d2015bdd04606378f22d4eecd2f1b28ee7a1f5f5102984",
    codex: "131cc08ceb0508c556eb0f27c267ce2c3e138e7a3f34f130427f436b52eb6c40",
  },
};

test("kiro-skills・subagent-delegation の節の本文は従来と同一である（2.3）", () => {
  for (const [id, expected] of Object.entries(BASELINE_SECTION_SHA256)) {
    const section = catalog.agentSections.find((item) => item.id === id);
    assert.ok(section, `${id} の節が無い`);
    for (const tool of ["claude", "codex"]) {
      assert.equal(createHash("sha256").update(section[tool], "utf8").digest("hex"), expected[tool], `${id} ${tool}`);
    }
  }
});

test("関門の登録は Claude の PreToolUse（Agent|Task）だけで、配置と配る範囲に 2 ファイルが入る（3.1）", () => {
  const gate = catalog.hooks.filter((hook) => hook.script === "delegate-gate.mjs");
  assert.deepEqual(gate, [
    { tools: ["claude"], event: "PreToolUse", matcher: "Agent|Task", script: "delegate-gate.mjs", args: ["pre-tool-use", "--tool", "claude"], timeout: 10 },
  ]);
  for (const name of ["delegate-gate.mjs", "delegate-gate-rules.mjs"]) {
    const file = `${DEPLOY_DIR}/${name}`;
    assert.ok(catalog.files.some((item) => item.path === file), file);
    assert.ok(pkg.files.includes(file), file);
  }
});
