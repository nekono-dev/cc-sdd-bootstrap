import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordPath, serializeRecords, agentsDir, agentFile, serializeAgent, parseAgent } from "../.agent-hooks/cc-sdd-bootstrap/delegate-gate-rules.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(repo, ".agent-hooks/cc-sdd-bootstrap/delegate-gate.mjs");
const rules = path.join(repo, ".agent-hooks/cc-sdd-bootstrap/delegate-gate-rules.mjs");

const MINUTE = 60 * 1000;

// 一時の根へ入口と判定部品を写す。記録の置き場（TMPDIR）も一時ディレクトリにして実利用の記録を汚さない
function fixture(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), "delegate-gate-test-"));
  const root = path.join(base, "repo");
  const tmp = path.join(base, "state");
  mkdirSync(tmp, { recursive: true });
  const hooks = path.join(root, ".agent-hooks/cc-sdd-bootstrap");
  mkdirSync(hooks, { recursive: true });
  copyFileSync(entry, path.join(hooks, "delegate-gate.mjs"));
  copyFileSync(rules, path.join(hooks, "delegate-gate-rules.mjs"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return { root, tmp, entry: path.join(hooks, "delegate-gate.mjs"), rulesFile: path.join(hooks, "delegate-gate-rules.mjs") };
}

function run(f, input, args = ["pre-tool-use", "--tool", "claude"]) {
  return spawnSync(process.execPath, [f.entry, ...args], {
    cwd: f.root, encoding: "utf8", input: typeof input === "string" ? input : JSON.stringify(input),
    env: { ...process.env, TMPDIR: f.tmp },
  });
}

function launch(subagentType, toolName = "Agent") {
  return { session_id: "s", tool_name: toolName, tool_input: { subagent_type: subagentType, prompt: "調べてください" } };
}

// 記録ファイルを一時の根に対応する場所へ書く
function writeRecords(f, records) {
  const file = recordPath(f.tmp, f.root);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, serializeRecords(records));
}

function denyReason(result) {
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output), ["hookSpecificOutput"]);
  assert.equal(output.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(output.hookSpecificOutput.permissionDecision, "deny");
  return output.hookSpecificOutput.permissionDecisionReason;
}

function assertAllowed(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
}

test("記録なしの調査・レビュー・デバッグの起動は、Agent と Task の両方で拒否する", (t) => {
  const f = fixture(t);
  for (const name of ["cc-sdd-review-sonnet", "cc-sdd-investigate-haiku", "cc-sdd-debug-sonnet"]) {
    for (const tool of ["Agent", "Task"]) {
      const reason = denyReason(run(f, launch(name, tool)));
      const lines = reason.split("\n");
      assert.equal(lines.length, 3, reason);
      assert.match(lines[1], /delegate\.mjs/);
      assert.match(lines[1], /--from claude/);
      assert.match(lines[1], new RegExp(`--role ${name.match(/cc-sdd-(\w+)-/)[1]}`));
    }
  }
});

test("成功の記録がある起動は拒否し、成功の文面を返す", (t) => {
  const f = fixture(t);
  writeRecords(f, { claude: { review: { at: Date.now() - MINUTE, code: 0 } } });
  const reason = denyReason(run(f, launch("cc-sdd-review-sonnet")));
  assert.equal(reason.split("\n").length, 3);
  assert.match(reason, /成功/);
});

test("期限を超えた失敗の記録（31 分前）は記録なし扱いで拒否する", (t) => {
  const f = fixture(t);
  writeRecords(f, { claude: { review: { at: Date.now() - 31 * MINUTE, code: 7 } } });
  denyReason(run(f, launch("cc-sdd-review-sonnet")));
});

test("期限内の失敗の記録（5 分前）は許可する", (t) => {
  const f = fixture(t);
  writeRecords(f, { claude: { review: { at: Date.now() - 5 * MINUTE, code: 7 } } });
  assertAllowed(run(f, launch("cc-sdd-review-sonnet")));
});

test("実装の定義・他のツール・対象外の名前は、記録がなくても許可する", (t) => {
  const f = fixture(t);
  for (const input of [
    launch("cc-sdd-implement-haiku"),
    { session_id: "s", tool_name: "Bash", tool_input: { command: "echo hello" } },
    { session_id: "s", tool_name: "Read", tool_input: { file_path: "/x" } },
    { session_id: "s", tool_name: "Agent", tool_input: { prompt: "subagent_type が無い" } },
    launch("general-purpose"),
  ]) {
    assertAllowed(run(f, input));
  }
});

test("判定できない入力は、記録がなくても許可する", (t) => {
  const f = fixture(t);
  for (const input of [
    "{",
    "[]",
    { session_id: "s", tool_name: "Agent", tool_input: [] },
    { session_id: "s", tool_name: 1, tool_input: { subagent_type: "cc-sdd-review-sonnet" } },
    { session_id: "s", tool_name: "Agent", tool_input: null },
  ]) {
    assertAllowed(run(f, input));
  }
});

test("引数が違うなら、記録がなくても許可する", (t) => {
  const f = fixture(t);
  const input = launch("cc-sdd-review-sonnet");
  assertAllowed(run(f, input, ["pre-tool-use", "--tool", "codex"]));
  assertAllowed(run(f, input, []));
  assertAllowed(run(f, input, ["user-prompt-submit", "--tool", "claude"]));
});

test("余分な引数・--tool の重複・--tool=claude 形式・順序違いは、記録がなくても許可する", (t) => {
  const f = fixture(t);
  const input = launch("cc-sdd-review-sonnet");
  for (const args of [
    ["pre-tool-use", "--tool", "claude", "--extra"],
    ["pre-tool-use", "--tool", "claude", "--tool", "codex"],
    ["pre-tool-use", "--tool", "codex", "--tool", "claude"],
    ["pre-tool-use", "--tool=claude"],
    ["pre-tool-use", "--tool", "claude", "pre-tool-use"],
    ["--tool", "claude", "pre-tool-use"],
  ]) {
    assertAllowed(run(f, input, args));
  }
});

test("壊れた記録・未来の時刻・未知の版の記録は許可する", (t) => {
  const f = fixture(t);
  const file = recordPath(f.tmp, f.root);
  mkdirSync(path.dirname(file), { recursive: true });
  for (const text of [
    "{",
    serializeRecords({ claude: { review: { at: Date.now() + 60 * MINUTE, code: 7 } } }),
    JSON.stringify({ version: 2, records: { claude: { review: { at: Date.now(), code: 7 } } } }),
  ]) {
    writeFileSync(file, text);
    assertAllowed(run(f, launch("cc-sdd-review-sonnet")));
  }
});

test("別の役割の失敗の記録は無関係で、対象の役割は拒否のまま", (t) => {
  const f = fixture(t);
  writeRecords(f, { claude: { investigate: { at: Date.now() - MINUTE, code: 7 } } });
  assertAllowed(run(f, launch("cc-sdd-investigate-haiku")));
  denyReason(run(f, launch("cc-sdd-review-sonnet")));
});

test("記録の置き場が読めないとき（ディレクトリがある）は許可する", (t) => {
  const f = fixture(t);
  mkdirSync(recordPath(f.tmp, f.root), { recursive: true });
  assertAllowed(run(f, launch("cc-sdd-review-sonnet")));
});

test("判定の部品が壊れていても終了コード 0・出力なしで、理由を標準エラーに出す", (t) => {
  const f = fixture(t);
  writeFileSync(f.rulesFile, "this is not valid javascript {{{");
  const result = run(f, launch("cc-sdd-review-sonnet"));
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^delegate-gate: フックの処理に失敗しました。詳細: .+\n$/);
});

// ---- 再開の取り締まり（要件 8） ----

const post = (subagentType, agentId) => ({
  session_id: "s", tool_name: "Agent",
  tool_input: { subagent_type: subagentType, prompt: "p" },
  tool_response: { agentId, agentType: subagentType },
});
const resume = (to) => ({ session_id: "s", tool_name: "SendMessage", tool_input: { to, message: "続けて" } });
const POST = ["post-tool-use", "--tool", "claude"];

const agentPath = (f, id) => agentFile(agentsDir(f.tmp, f.root), id);
const readAgent = (f, id) => parseAgent(readFileSync(agentPath(f, id), "utf8"), Date.now());
// 担当の記録を 1 件書く
function writeAgent(f, id, role, at = Date.now()) {
  mkdirSync(agentsDir(f.tmp, f.root), { recursive: true });
  writeFileSync(agentPath(f, id), serializeAgent(role, at));
}

test("PostToolUse: 静的な定義の起動後に識別子と役割を記録する。実装・識別子なし・不正な識別子・対象外の引数は書かない", (t) => {
  const f = fixture(t);
  assertAllowed(run(f, post("cc-sdd-review-sonnet", "ag1"), POST));
  const parsed = readAgent(f, "ag1");
  assert.equal(parsed.ok, true);
  assert.equal(parsed.role, "review");
  assertAllowed(run(f, post("cc-sdd-implement-haiku", "ag2"), POST));
  assertAllowed(run(f, post("cc-sdd-debug-sonnet", undefined), POST));
  assertAllowed(run(f, post("cc-sdd-debug-sonnet", "../escape"), POST));
  assertAllowed(run(f, post("cc-sdd-debug-sonnet", "ag3"), ["post-tool-use", "--tool", "claude", "x"]));
  assert.deepEqual(readdirSync(agentsDir(f.tmp, f.root)), ["ag1.json"]);
});

test("PostToolUse: 入力に定義名が無いときは応答の agentType から役割を取り、対象外なら書かない。入力に対象外の定義名があるときは応答と食い違っても書かない", (t) => {
  const f = fixture(t);
  assertAllowed(run(f, { tool_name: "Agent", tool_input: { prompt: "p" }, tool_response: { agentId: "ag9", agentType: "cc-sdd-debug-sonnet" } }, POST));
  assert.equal(readAgent(f, "ag9").role, "debug");
  assertAllowed(run(f, { tool_name: "Agent", tool_input: {}, tool_response: { agentId: "ag8", agentType: "general-purpose" } }, POST));
  assertAllowed(run(f, { tool_name: "Agent", tool_input: { subagent_type: "cc-sdd-implement-haiku" }, tool_response: { agentId: "ag7", agentType: "cc-sdd-review-sonnet" } }, POST));
  assert.deepEqual(readdirSync(agentsDir(f.tmp, f.root)), ["ag9.json"]);
});

test("PostToolUse: 並行して起動後の記録が走っても、どの識別子も失われない", async (t) => {
  const f = fixture(t);
  const count = 24;
  const runs = Array.from({ length: count }, (_, i) => new Promise((resolve) => {
    const child = spawn(process.execPath, [f.entry, ...POST], { cwd: f.root, env: { ...process.env, TMPDIR: f.tmp } });
    child.on("close", (code) => resolve(code));
    child.stdin.end(JSON.stringify(post("cc-sdd-review-sonnet", `par${i}`)));
  }));
  assert.deepEqual(await Promise.all(runs), Array(count).fill(0));
  for (let i = 0; i < count; i++) assert.equal(readAgent(f, `par${i}`).role, "review", `par${i}`);
});

test("PostToolUse: 書くとき、24 時間より古い記録・古い壊れた記録を取り除く", (t) => {
  const f = fixture(t);
  writeAgent(f, "stale", "review", Date.now() - 25 * 60 * MINUTE);
  writeFileSync(agentPath(f, "broken"), "{broken");
  const old = new Date(Date.now() - 25 * 60 * MINUTE);
  utimesSync(agentPath(f, "broken"), old, old);
  writeAgent(f, "fresh", "debug");
  assertAllowed(run(f, post("cc-sdd-review-sonnet", "ag1"), POST));
  assert.deepEqual(readdirSync(agentsDir(f.tmp, f.root)).sort(), ["ag1.json", "fresh.json"]);
});

test("PostToolUse: 取り除きは、時刻が（掃除の基準より）未来の記録・新しい壊れた記録・新しい一時ファイルを消さない。古い一時ファイルは消す", (t) => {
  const f = fixture(t);
  writeAgent(f, "future", "review", Date.now() + 60_000);
  writeFileSync(agentPath(f, "brokenNew"), "{broken");
  const dir = agentsDir(f.tmp, f.root);
  writeFileSync(path.join(dir, "x.1.tmp"), "t");
  writeFileSync(path.join(dir, "y.2.tmp"), "t");
  const old = new Date(Date.now() - 25 * 60 * MINUTE);
  utimesSync(path.join(dir, "y.2.tmp"), old, old);
  assertAllowed(run(f, post("cc-sdd-review-sonnet", "ag1"), POST));
  assert.deepEqual(readdirSync(dir).sort(), ["ag1.json", "brokenNew.json", "future.json", "x.1.tmp"]);
});

test("PostToolUse: 記録の置き場に書けなくても、終了コード 0 で作業を止めない", (t) => {
  const f = fixture(t);
  // 置き場の親を「ファイル」にして、ディレクトリを作れない状態にする
  writeFileSync(path.join(f.tmp, "cc-sdd-bootstrap-delegate"), "x");
  const result = run(f, post("cc-sdd-review-sonnet", "ag1"), POST);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /delegate-gate/);
});

test("SendMessage: 記録にある担当への再開は、委任の記録で拒否・許可が決まる", (t) => {
  const f = fixture(t);
  run(f, post("cc-sdd-review-sonnet", "ag1"), POST);
  const reason = denyReason(run(f, resume("ag1")));
  assert.match(reason, /再開/);
  assert.match(reason, /--role review/);
  const now = Date.now();
  writeRecords(f, { claude: { review: { at: now, code: 0 } } });
  assert.match(denyReason(run(f, resume("ag1"))), /成功/);
  writeRecords(f, { claude: { review: { at: now, code: 3 } } });
  assertAllowed(run(f, resume("ag1")));
  writeRecords(f, { claude: { review: { at: now - 31 * MINUTE, code: 3 } } });
  denyReason(run(f, resume("ag1")));
  // 別の役割の失敗では許可されない
  writeRecords(f, { claude: { debug: { at: now, code: 3 } } });
  denyReason(run(f, resume("ag1")));
});

test("SendMessage: 記録に無い宛先・不正な宛先・壊れた記録・未来の時刻・PostToolUse の段階は許可", (t) => {
  const f = fixture(t);
  assertAllowed(run(f, resume("unknown")));
  assertAllowed(run(f, resume("__proto__")));
  assertAllowed(run(f, resume("../x")));
  assertAllowed(run(f, { tool_name: "SendMessage", tool_input: { to: 5 } }));
  mkdirSync(agentsDir(f.tmp, f.root), { recursive: true });
  writeFileSync(agentPath(f, "ag1"), "{broken");
  assertAllowed(run(f, resume("ag1")));
  writeAgent(f, "ag1", "review");
  denyReason(run(f, resume("ag1")));
  assertAllowed(run(f, resume("ag1"), POST));
  writeAgent(f, "ag1", "review", Date.now() + 99999);
  assertAllowed(run(f, resume("ag1")));
});
