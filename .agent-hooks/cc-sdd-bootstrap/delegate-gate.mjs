// 委任の関門の入口（Claude の PreToolUse フック）。
// Agent・Task の起動で、調査・レビュー・デバッグの定義を、委任の記録に基づいて拒否する。
// 判定できないとき・例外のときは許可に倒す（何も出さず終了コード 0）。
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// 引数がちょうど `pre-tool-use --tool claude`（3 要素・この順）のときだけ true。
// 余分な引数・重複した --tool・--tool=claude 形式・順序違いは対象にしない（この関門は作用しない）
function isTargetArguments(argv) {
  return argv.length === 3 && argv[0] === "pre-tool-use" && argv[1] === "--tool" && argv[2] === "claude";
}

async function readInput() {
  let raw = "";
  for await (const part of process.stdin) raw += part;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value;
  } catch {
    return null;
  }
}

// 記録を読む。ファイルが無ければ null（記録なし）。読めない・壊れていれば false（許可に倒す）
async function readRecords(recordFile, parseRecords) {
  let text;
  try {
    text = await fs.readFile(recordFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    return false;
  }
  const parsed = parseRecords(text, Date.now());
  return parsed.ok ? parsed.records : false;
}

async function run() {
  if (!isTargetArguments(process.argv.slice(2))) {
    await readInput();
    return;
  }
  const input = await readInput();
  if (!input) return;
  if (typeof input.tool_name !== "string") return;
  if (!input.tool_input || typeof input.tool_input !== "object" || Array.isArray(input.tool_input)) return;
  if (input.tool_name !== "Agent" && input.tool_name !== "Task") return;

  // 判定部品は起動の後で動的に読む。部品の読み込みの失敗も例外として許可に倒すため
  // （静的 import では、読み込みに失敗するとこの run() に届かず終了コード 1 で落ちてしまう）
  const { roleOf, parseRecords, decideLaunch, recordPath } = await import(new URL("./delegate-gate-rules.mjs", import.meta.url).href);

  const role = roleOf(input.tool_input.subagent_type);
  if (role === null) return;

  const records = await readRecords(recordPath(os.tmpdir(), root), parseRecords);
  if (records === false) return;

  const decision = decideLaunch({ role, records, now: Date.now() });
  if (!decision.allow) {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: decision.reason,
    } })}\n`);
  }
}

run().catch((error) => {
  const detail = error.message || "詳細のないエラーです。";
  process.stderr.write(`delegate-gate: フックの処理に失敗しました。詳細: ${detail}\n`);
  process.exitCode = 0;
});
