// 委任の関門の入口（Claude の PreToolUse フック）。
// Agent・Task の起動、起動済みの担当への再開（SendMessage）で、調査・レビュー・デバッグを、委任の記録に基づいて拒否する。
// 起動の後（PostToolUse）に、担当の識別子と役割を記録する（再開の判定に使う）。
// 判定できないとき・例外のときは許可に倒す（何も出さず終了コード 0）。
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// 引数がちょうど `pre-tool-use|post-tool-use --tool claude`（3 要素・この順）のとき、その段階を返す。それ以外は null。
// 余分な引数・重複した --tool・--tool=claude 形式・順序違いは対象にしない（この関門は作用しない）
function phaseOf(argv) {
  if (argv.length !== 3 || argv[1] !== "--tool" || argv[2] !== "claude") return null;
  return argv[0] === "pre-tool-use" || argv[0] === "post-tool-use" ? argv[0] : null;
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

function deny(reason) {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: {
    hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason,
  } })}\n`);
}

// 委任の記録から起動・再開の可否を判定し、拒否なら出力する
async function judge(rules, role, action) {
  const records = await readRecords(rules.recordPath(os.tmpdir(), root), rules.parseRecords);
  if (records === false) return;
  const decision = rules.decideLaunch({ role, records, now: Date.now() });
  if (!decision.allow) {
    deny(action === "resume" ? rules.messageDeny(role, decision.kind, "resume") : decision.reason);
  }
}

// 起動した担当の識別子と役割を、担当ごとの 1 ファイルに書く（一時ファイル → rename で原子的に）。
// 読み・更新・書きが無いので並行しても失われない。古い記録の取り除きは、できる範囲で行う
async function recordAgentLaunch(rules, input, role) {
  const response = input.tool_response;
  const id = response && typeof response === "object" ? response.agentId : undefined;
  const dir = rules.agentsDir(os.tmpdir(), root);
  const file = rules.agentFile(dir, id);
  if (file === null) return;
  await fs.mkdir(dir, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, rules.serializeAgent(role, Date.now()));
  await fs.rename(temp, file);
  await prune(rules, dir).catch(() => {});
}

async function prune(rules, dir) {
  const now = Date.now();
  const entries = [];
  for (const name of await fs.readdir(dir)) {
    if (!name.endsWith(".json") && !name.endsWith(".tmp")) continue;
    const file = path.join(dir, name);
    let at = null;
    try {
      // 読めない・形が違う記録と一時ファイルは、ファイルの更新時刻で古さを見る（新しいものは書いている最中かもしれない）
      const stat = await fs.stat(file);
      at = name.endsWith(".json") ? rules.agentTime(await fs.readFile(file, "utf8")) : null;
      if (at === null) at = Math.floor(stat.mtimeMs);
    } catch {
      continue; // 読む間に消えた・読めない。触らない
    }
    entries.push({ name, at });
  }
  for (const name of rules.planPrune(entries, now)) await fs.rm(path.join(dir, name), { force: true });
}

// 宛先の識別子の役割を読む。記録が無い・壊れている・読めないときは null（許可に倒す）
async function roleOfTarget(rules, to) {
  const file = rules.agentFile(rules.agentsDir(os.tmpdir(), root), to);
  if (file === null) return null;
  try {
    const parsed = rules.parseAgent(await fs.readFile(file, "utf8"), Date.now());
    return parsed.ok ? parsed.role : null;
  } catch {
    return null;
  }
}

async function run() {
  const phase = phaseOf(process.argv.slice(2));
  if (phase === null) {
    await readInput();
    return;
  }
  const input = await readInput();
  if (!input) return;
  if (typeof input.tool_name !== "string") return;
  if (!input.tool_input || typeof input.tool_input !== "object" || Array.isArray(input.tool_input)) return;
  const launching = input.tool_name === "Agent" || input.tool_name === "Task";
  const resuming = phase === "pre-tool-use" && input.tool_name === "SendMessage";
  if (!launching && !resuming) return;

  // 判定部品は起動の後で動的に読む。部品の読み込みの失敗も例外として許可に倒すため
  // （静的 import では、読み込みに失敗するとこの run() に届かず終了コード 1 で落ちてしまう）
  const rules = await import(new URL("./delegate-gate-rules.mjs", import.meta.url).href);

  if (resuming) {
    const to = input.tool_input.to;
    if (typeof to !== "string") return;
    const role = await roleOfTarget(rules, to);
    if (role === null) return;
    await judge(rules, role, "resume");
    return;
  }

  if (phase === "post-tool-use") {
    // 役割は入力の定義名を先に、無ければ応答の agentType から取る
    const response = input.tool_response;
    const given = input.tool_input.subagent_type;
    const role = typeof given === "string" && given !== ""
      ? rules.roleOf(given)
      : rules.roleOf(response && typeof response === "object" ? response.agentType : undefined);
    if (role !== null) await recordAgentLaunch(rules, input, role);
    return;
  }
  const role = rules.roleOf(input.tool_input.subagent_type);
  if (role === null) return;
  await judge(rules, role, "launch");
}

run().catch((error) => {
  const detail = error.message || "詳細のないエラーです。";
  process.stderr.write(`delegate-gate: フックの処理に失敗しました。詳細: ${detail}\n`);
  process.exitCode = 0;
});
