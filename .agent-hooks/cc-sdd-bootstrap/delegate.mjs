// 別の提供元の入口。調査・レビュー・デバッグを、固定の対応表どおりに別の提供元の CLI へ読み取り専用で委任する。
// 役割表・設定による上書き・モデル名の解決の仕組みは持たない（実装は同じ提供元の静的な定義が担う）。
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { bypassFlagSupported, readTrustSetting } from "./codex-trust.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const ROLES = ["investigate", "review", "debug"];
const FROMS = ["claude", "codex"];
// Claude Code の子に渡さない環境変数。推論量を一律に上書きするものと、Claude Code のセッションの中であることを示すもの
const CLAUDE_ENV_TO_DROP = ["CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_EFFORT", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"];
// 止めるときの共通の案内。Stop を受ける 1 か所で、標準エラーに 1 回だけ出す（個々の理由には付けない）
const FALLBACK_HINT = "同じ提供元の静的な定義で行うこともできます（Claude Code なら cc-sdd-investigate-haiku・cc-sdd-review-sonnet・cc-sdd-debug-sonnet、Codex は指揮役自身）。";

// 固定の対応表。委任先は --from の別の提供元。権限は読み取り専用
// Codex の子は系統（luna・terra）の名前を一覧から求める。Claude Code の子は別名（haiku・sonnet）をそのまま使う
const DELEGATIONS = {
  claude: {
    target: "codex",
    investigate: { family: "luna", effort: "high" },
    review: { family: "terra", effort: "medium" },
    debug: { family: "terra", effort: "medium" },
  },
  codex: {
    target: "claude",
    investigate: { model: "haiku", effort: "high" },
    review: { model: "sonnet", effort: "medium" },
    debug: { model: "sonnet", effort: "medium" },
  },
};

/** 止める（理由を標準エラーに出して終了 2）ための例外 */
class Stop extends Error {}
const stop = (message) => { throw new Stop(message); };

/** 引数を読む。誤りは Stop。引数は --from・--role・--instructions の 3 つだけ */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!["--from", "--role", "--instructions"].includes(a)) stop(`不明な引数です: ${a}`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--") || v.trim() === "") stop(`${a} の値がありません`);
    out[a.slice(2)] = v;
    i += 1;
  }
  if (out.role === "implement") {
    stop("--role implement は別の提供元へ委任しません。子は起動しません");
  }
  if (!FROMS.includes(out.from)) stop("--from は claude か codex を指定してください");
  if (!ROLES.includes(out.role)) stop(`--role は ${ROLES.join("・")} のどれかを指定してください`);
  if (out.instructions === undefined) stop("--instructions（指示のファイル）が必要です");
  return out;
}

/** codex debug models の出力から、系統の名前（-<系統> で終わり表示対象）のうち優先度が最小のものを求める。求められなければ null */
function codexModelName(family) {
  // 標準入力は使わない。Codex の制限付きサンドボックスでは、標準入力のパイプを閉じる処理が失敗して一覧を捨ててしまうため
  const r = spawnSync("codex", ["debug", "models"], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
  if (r.error || r.status !== 0) return null;
  let value;
  try { value = JSON.parse(r.stdout); } catch { return null; }
  if (typeof value !== "object" || value === null || !Array.isArray(value.models)) return null;
  const hits = value.models
    .filter((m) => typeof m === "object" && m !== null && typeof m.slug === "string")
    .filter((m) => m.visibility === "list" && m.slug.endsWith(`-${family}`))
    .map((m) => ({ slug: m.slug, priority: typeof m.priority === "number" ? m.priority : Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.priority - b.priority);
  return hits[0]?.slug ?? null;
}

/** 対応表から委任先・モデル名・推論量を決める。Codex のモデル名が求められなければ Stop */
function decide({ from, role }) {
  const row = DELEGATIONS[from][role];
  const target = DELEGATIONS[from].target;
  if (target === "claude") return { target, model: row.model, effort: row.effort };
  const model = codexModelName(row.family);
  if (model === null) {
    stop(`Codex のモデルの一覧から ${row.family} のモデル名を求められません`);
  }
  return { target, model, effort: row.effort };
}

/** 子の CLI の引数列。並びは従来の buildCliCommand と同じ */
function buildCliCommand(target, { model, effort, bypassHookTrust }) {
  if (target === "codex") {
    return {
      command: "codex",
      args: ["-a", "never", "exec", ...(bypassHookTrust ? ["--dangerously-bypass-hook-trust"] : []), "--sandbox", "read-only",
        "--model", model, "--config", `model_reasoning_effort="${effort}"`, "--cd", root, "-"],
    };
  }
  return { command: "claude", args: ["-p", "--model", model, "--effort", effort, "--tools", "Read,Grep,Glob"] };
}

/** 指示のファイルを開く。読めない・通常のファイルでなければ Stop。開いた記述子は呼び出し元が閉じる */
function openInstructions(instructions) {
  let fd;
  try {
    fd = openSync(instructions, "r");
  } catch (error) {
    return stop(`指示のファイルを読み取れません: ${instructions}（${error.code ?? error.message}）。子は起動しません`);
  }
  if (!fstatSync(fd).isFile()) {
    closeSync(fd);
    return stop(`指示のファイルが通常のファイルではありません: ${instructions}。子は起動しません`);
  }
  return fd;
}

/**
 * 委任の結果（指揮役・役割・時刻・終了コード）を記録する。どの失敗も握りつぶし、出力・終了コード・例外の流れを変えない（要件 5.4）。
 * 判定の部品は静的に読まず、ここで読む。部品が無い・壊れている導入先でも、委任そのものは従来どおり動く（記録を諦めるだけ）。
 */
async function recordResultSafely(args, code) {
  try {
    const rules = await import("./delegate-gate-rules.mjs");
    const file = rules.recordPath(os.tmpdir(), root);
    let records = null;
    try {
      const parsed = rules.parseRecords(readFileSync(file, "utf8"), Date.now());
      // 読めない・壊れている記録は空から書き直す（形の違う記録を判定に混ぜないため）
      if (parsed.ok) records = parsed.records;
    } catch {
      records = null;
    }
    const next = rules.recordResult(records, args.from, args.role, { at: Date.now(), code });
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // 一時ファイルへ書いてから rename で置き換える（読み手が中途半端なファイルを見ないように）
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, rules.serializeRecords(next), { mode: 0o600 });
    renameSync(tmp, file);
  } catch {
    // 記録の失敗は握りつぶす（委任の出力・終了コードを変えないため）
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fd = openInstructions(args.instructions);
  try {
    let code = 2;
    let stopped = null;
    try {
      code = await delegate(args, fd);
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      stopped = error;
    }
    // 記録は成功・失敗のどの経路でも、ここの 1 か所だけで行う（指示のファイルを開けた後の区間のみ）
    await recordResultSafely(args, code);
    if (stopped !== null) throw stopped;
    return code;
  } finally {
    closeSync(fd);
  }
}

/** 指示のファイルを開いたあとの本体。子の終了コードを返す。止めるときは Stop を投げる */
async function delegate(args, fd) {
  const { target, model, effort } = decide(args);
  // Codex の子は、設定 codex.trustHooks が false でなければ承認を省く指定を付ける（既定は true）
  const bypassHookTrust = target === "codex" && readTrustSetting(root);
  if (bypassHookTrust && !bypassFlagSupported()) {
    return stop("この Codex は承認を省く指定（--dangerously-bypass-hook-trust）を受け付けません。Codex を更新するか、設定 codex.trustHooks を false にして、対話の画面で手でフックを承認してください。子は起動しません");
  }
  process.stderr.write(`委任先: ${target} モデル: ${model} 推論量: ${effort} 権限: read-only\n`);
  if (bypassHookTrust) process.stderr.write("delegate: 承認の確認を省く指定（--dangerously-bypass-hook-trust）を付けて委任先を起動します\n");
  const cmd = buildCliCommand(target, { model, effort, bypassHookTrust });
  const env = { ...process.env };
  if (cmd.command === "claude") for (const k of CLAUDE_ENV_TO_DROP) delete env[k];
  // 指示のファイルは開いた記述子をそのまま標準入力にする（パイプへの書き込みと close は Codex のサンドボックスで EPERM になるため）
  const r = spawnSync(cmd.command, cmd.args, { cwd: root, env, stdio: [fd, "inherit", "inherit"] });
  if (r.error) {
    return stop(`委任先の CLI（${cmd.command}）を起動できません（${r.error.code ?? r.error.message}）`);
  }
  const code = r.status ?? 1;
  process.stderr.write(code === 0 ? "委任先の終了: 成功（終了コード 0）\n" : `委任先の終了: 失敗（終了コード ${code}）\n`);
  // 指定を付けた子が終了コード 2 のときは、指定が受け付けられなかった可能性を案内する
  if (bypassHookTrust && code === 2) {
    process.stderr.write("delegate: 終了コード 2 は引数の拒否の可能性があります。承認を省く指定が受け付けられなかった場合は、Codex を更新するか、設定 codex.trustHooks を false にして手でフックを承認してください\n");
  }
  return code;
}

main().then(
  (code) => { process.exitCode = code; },
  (error) => {
    // 止める理由の後ろに、同じ提供元の静的な定義の案内を 1 回だけ付ける。予期しない例外には付けない
    if (error instanceof Stop) process.stderr.write(`delegate: ${error.message}\ndelegate: ${FALLBACK_HINT}\n`);
    else process.stderr.write(`delegate: 予期しない誤りです。詳細: ${error.message || "詳細なし"}\n`);
    process.exitCode = 2;
  },
);
