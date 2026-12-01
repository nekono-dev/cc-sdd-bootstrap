// 委任の関門の受け入れの順序を、実際の記録ファイルで確かめる統合テスト。
// 一時の導入先に、委任の入口（delegate.mjs）と関門の入口（delegate-gate.mjs）を写し、
// 偽の codex・claude を PATH の先頭に置く。記録の置き場（TMPDIR）は両方の入口で同じ一時ディレクトリにする。
// 記録は委任の入口の実行で作り、関門の判定はそれを読む（時刻の書き換えだけは直接書く）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
// 記録の道筋と書き方は、判定の部品をそのまま使う（書き手と読み手の食い違いを防ぐため）
import { recordPath, serializeRecords } from "../.agent-hooks/cc-sdd-bootstrap/delegate-gate-rules.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hooksSrc = path.join(repo, ".agent-hooks/cc-sdd-bootstrap");
const FILES = ["delegate.mjs", "delegate-gate.mjs", "delegate-gate-rules.mjs", "codex-trust.mjs", "codex-trust-rules.mjs"];

const MINUTE = 60 * 1000;

// 偽の codex の model 一覧（委任の入口が Codex の系統の名前を求めるため）
const CATALOG = { models: [
  { slug: "gpt-6-luna", visibility: "list", priority: 4 },
  { slug: "gpt-6.1-terra", visibility: "list", priority: 3 },
] };

// 偽の codex。診断の呼び出し（debug models・exec --help）には成功して答え、子の起動は FAKE_EXIT_codex の終了コードで返す
const FAKE_CODEX = `#!${process.execPath}
const a = process.argv.slice(2);
if (a[0] === "debug" && a[1] === "models") { process.stdout.write(${JSON.stringify(JSON.stringify(CATALOG))}); process.exit(0); }
if (a[0] === "exec" && a[1] === "--help") { process.stdout.write("  --dangerously-bypass-hook-trust  フックの承認の確認を省きます\\n"); process.exit(0); }
process.stdout.write("子の出力 codex\\n");
const code = process.env.FAKE_EXIT_codex;
process.exit(code !== undefined ? Number(code) : 0);
`;

// 偽の claude。この統合テストでは Codex から Claude への委任は使わないが、PATH の形を揃えるために置く
const FAKE_CLAUDE = `#!${process.execPath}
const code = process.env.FAKE_EXIT_claude;
process.stdout.write("子の出力 claude\\n");
process.exit(code !== undefined ? Number(code) : 0);
`;

// 一時の導入先を作る。記録の置き場（TMPDIR）も一時ディレクトリにして、利用者の記録を汚さない
function fixture(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), "delegate-enforcement-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "repo");
  const tmp = path.join(base, "state");
  const bin = path.join(base, "bin");
  mkdirSync(tmp, { recursive: true });
  mkdirSync(bin, { recursive: true });
  const hooks = path.join(root, ".agent-hooks/cc-sdd-bootstrap");
  mkdirSync(hooks, { recursive: true });
  for (const f of FILES) copyFileSync(path.join(hooksSrc, f), path.join(hooks, f));
  for (const [name, body] of [["codex", FAKE_CODEX], ["claude", FAKE_CLAUDE]]) {
    const file = path.join(bin, name);
    writeFileSync(file, body);
    chmodSync(file, 0o755);
  }
  const instr = path.join(root, "instr.md");
  writeFileSync(instr, "指示\n");
  // 記録の道筋は、入口が読む実体のパス（realpath）で求める
  const realRoot = realpathSync(root);
  return {
    root: realRoot,
    tmp,
    bin,
    instr,
    delegateFile: path.join(realRoot, ".agent-hooks/cc-sdd-bootstrap/delegate.mjs"),
    gateFile: path.join(realRoot, ".agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs"),
    recordFile: recordPath(tmp, realRoot),
  };
}

// 委任の入口を実行する。code は偽の codex の終了コード。
// entry は "absolute"（絶対パス）か "relative"（cwd を根にした相対パス）。
function runDelegate(f, role, { code = 0, entry = "absolute", cwd = f.root } = {}) {
  const file = entry === "absolute" ? f.delegateFile : ".agent-hooks/cc-sdd-bootstrap/delegate.mjs";
  const r = spawnSync(process.execPath, [file, "--from", "claude", "--role", role, "--instructions", f.instr], {
    cwd, encoding: "utf8",
    env: { ...process.env, TMPDIR: f.tmp, PATH: `${f.bin}:${process.env.PATH}`, FAKE_EXIT_codex: String(code) },
  });
  assert.equal(r.status, code, r.stderr);
  return r;
}

// 関門の入口を、PreToolUse の JSON を標準入力に渡して実行する
function runGate(f, subagentType, { tool = "Agent", entry = "absolute", cwd = f.root, file } = {}) {
  const target = file ?? (entry === "absolute" ? f.gateFile : ".agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs");
  return spawnSync(process.execPath, [target, "pre-tool-use", "--tool", "claude"], {
    cwd, encoding: "utf8",
    input: JSON.stringify({ session_id: "s", tool_name: tool, tool_input: { subagent_type: subagentType, prompt: "調べてください" } }),
    env: { ...process.env, TMPDIR: f.tmp },
  });
}

// 拒否の出力（deny の JSON）から理由を取り出す。拒否でなければ失敗させる
function denyReason(result) {
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output), ["hookSpecificOutput"]);
  assert.equal(output.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(output.hookSpecificOutput.permissionDecision, "deny");
  return output.hookSpecificOutput.permissionDecisionReason;
}

// 判定による許可であることを確かめる（標準出力が空・終了コード 0・標準エラーが空）。
// 関門の例外による許可は標準エラーに `delegate-gate:` の行が出るため、ここで区別できる
function assertAllowed(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
}

// 記録ファイルの特定の役割の時刻を、今から何分前かに書き換える（期限の確認用）
function setRecordAgo(f, role, minutesAgo) {
  const data = JSON.parse(readFileSync(f.recordFile, "utf8"));
  data.records.claude[role].at = Date.now() - minutesAgo * MINUTE;
  writeFileSync(f.recordFile, serializeRecords(data.records));
}

test("(a) 記録なしでレビュー担当の起動は拒否され、2 行目に --role review のコマンドが出る", (t) => {
  const f = fixture(t);
  const reason = denyReason(runGate(f, "cc-sdd-review-sonnet"));
  const lines = reason.split("\n");
  assert.equal(lines.length, 3, reason);
  assert.match(lines[1], /delegate\.mjs/);
  assert.match(lines[1], /--from claude/);
  assert.match(lines[1], /--role review/);
});

test("(b) 委任を失敗させた後は、同じ起動が許可される", (t) => {
  const f = fixture(t);
  denyReason(runGate(f, "cc-sdd-review-sonnet"));
  runDelegate(f, "review", { code: 7 });
  assert.equal(existsSync(f.recordFile), true);
  assertAllowed(runGate(f, "cc-sdd-review-sonnet"));
});

test("(c) 委任を成功させた後は、同じ起動が拒否される。失敗・成功・失敗と繰り返すと、拒否と許可が切り替わる", (t) => {
  const f = fixture(t);
  runDelegate(f, "review", { code: 7 });
  assertAllowed(runGate(f, "cc-sdd-review-sonnet"));

  runDelegate(f, "review", { code: 0 });
  const reason = denyReason(runGate(f, "cc-sdd-review-sonnet"));
  assert.match(reason, /成功/);
  assert.match(reason.split("\n")[1], /--role review/);

  runDelegate(f, "review", { code: 7 });
  assertAllowed(runGate(f, "cc-sdd-review-sonnet"));
});

test("(d) 実装の定義は、記録なし・成功・失敗のどの状態でも常に許可される", (t) => {
  const f = fixture(t);
  assertAllowed(runGate(f, "cc-sdd-implement-haiku"));

  runDelegate(f, "review", { code: 0 });
  assertAllowed(runGate(f, "cc-sdd-implement-haiku"));

  runDelegate(f, "review", { code: 7 });
  assertAllowed(runGate(f, "cc-sdd-implement-haiku"));
});

test("(e) 別の役割の失敗の記録では許可されず、対象の役割は拒否のまま。調査の起動は許可される", (t) => {
  const f = fixture(t);
  runDelegate(f, "investigate", { code: 7 });
  assert.match(denyReason(runGate(f, "cc-sdd-review-sonnet")).split("\n")[1], /--role review/);
  assertAllowed(runGate(f, "cc-sdd-investigate-haiku"));
});

test("(f) 30 分を過ぎた失敗の記録（31 分前）は拒否し、29 分前なら許可する", (t) => {
  const f = fixture(t);
  runDelegate(f, "review", { code: 7 });

  setRecordAgo(f, "review", 31);
  denyReason(runGate(f, "cc-sdd-review-sonnet"));

  setRecordAgo(f, "review", 29);
  assertAllowed(runGate(f, "cc-sdd-review-sonnet"));
});

test("(g) 絶対パスと相対パスの呼び方で、書き手と読み手が同じ記録を指す", (t) => {
  const f = fixture(t);
  // 相対パスの委任の入口（cwd を根に）で失敗を記録し、絶対パスの関門で許可を確かめる
  runDelegate(f, "review", { code: 7, entry: "relative" });
  assertAllowed(runGate(f, "cc-sdd-review-sonnet", { entry: "absolute" }));

  // 絶対パスの委任の入口で成功を記録し、相対パスの関門（cwd を根に）で拒否を確かめる
  runDelegate(f, "review", { code: 0, entry: "absolute" });
  denyReason(runGate(f, "cc-sdd-review-sonnet", { entry: "relative" }));
});

test("(g) 根へのシンボリックリンク経由で関門を動かしても、実体の根と同じ記録を指す", (t) => {
  const f = fixture(t);
  const link = path.join(path.dirname(f.root), "repo-link");
  symlinkSync(f.root, link, "dir");
  // 実体の根の委任の入口で失敗を記録し、シンボリックリンク経由の関門で許可を確かめる
  runDelegate(f, "review", { code: 7 });
  const viaLink = path.join(link, ".agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs");
  assertAllowed(runGate(f, "cc-sdd-review-sonnet", { file: viaLink, cwd: link }));
});

test("(h) 委任の入口が書いた記録を壊すと、判定できないので許可する（標準エラーも空）", (t) => {
  const f = fixture(t);
  // 委任の入口（成功）で記録を作らせ、その時点で関門が拒否することを確かめる（記録が効いている証拠）
  runDelegate(f, "review", { code: 0 });
  assert.equal(existsSync(f.recordFile), true);
  denyReason(runGate(f, "cc-sdd-review-sonnet"));

  // 実際の記録ファイルを JSON でない文字列に書き換えると、同じ起動が許可される
  writeFileSync(f.recordFile, "これは JSON ではありません");
  assertAllowed(runGate(f, "cc-sdd-review-sonnet"));
});

// ---- (i) 再開（SendMessage）の取り締まり（要件 8）: 実ファイルの記録で、起動 → 記録 → 再開を通す ----

function runGateRaw(f, args, input) {
  return spawnSync(process.execPath, [f.gateFile, ...args], {
    cwd: f.root, encoding: "utf8", input: JSON.stringify(input), env: { ...process.env, TMPDIR: f.tmp },
  });
}

test("(i) 起動した担当への再開は、委任の記録で拒否・許可が決まり、実装の担当・未知の宛先には作用しない", (t) => {
  const f = fixture(t);
  const post = (type, id) => runGateRaw(f, ["post-tool-use", "--tool", "claude"], {
    tool_name: "Agent", tool_input: { subagent_type: type }, tool_response: { agentId: id },
  });
  const resume = (to) => runGateRaw(f, ["pre-tool-use", "--tool", "claude"], {
    tool_name: "SendMessage", tool_input: { to, message: "続き" },
  });
  // 委任を失敗させて起動 → 記録
  runDelegate(f, "review", { code: 7 });
  assertAllowed(runGate(f, "cc-sdd-review-sonnet"));
  assertAllowed(post("cc-sdd-review-sonnet", "rv1"));
  assertAllowed(post("cc-sdd-implement-haiku", "im1"));
  // 失敗の記録の間は再開できる
  assertAllowed(resume("rv1"));
  // 委任が成功したら、同じ担当への再開は拒否される
  runDelegate(f, "review", { code: 0 });
  assert.match(denyReason(resume("rv1")), /--role review/);
  // 実装の担当・未知の宛先は常に許可
  assertAllowed(resume("im1"));
  assertAllowed(resume("nobody"));
  // 期限（30 分）を過ぎた失敗の記録では、再開も拒否される
  setRecordAgo(f, "review", 31);
  denyReason(resume("rv1"));
});
