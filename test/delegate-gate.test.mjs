import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordPath, serializeRecords } from "../.agent-hooks/cc-sdd-bootstrap/delegate-gate-rules.mjs";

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
