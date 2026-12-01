// 委任の関門の純粋な判定部品。
// 時計・ファイル・環境変数は読まない（now は呼び出し側が渡す）。
// 標準モジュール（node:path・node:crypto）以外は読み込まない。
import path from "node:path";
import { createHash } from "node:crypto";

// 失敗の記録が有効な期間（30 分）
export const WINDOW_MS = 30 * 60 * 1000;

// 対象の役割。実装の役割は含まない
const ROLES = ["investigate", "review", "debug"];
// 記録を書ける指揮役
const SOURCES = ["claude", "codex"];

// 静的な定義の名前（cc-sdd-<役割>-<系統>）
const STATIC_NAME = /^cc-sdd-(investigate|review|debug)-[a-z0-9]+$/;

// 安全に own プロパティを読む（プロトタイプ上の値を拾わない）
const own = (object, key) =>
  object !== null && typeof object === "object" && Object.hasOwn(object, key)
    ? object[key]
    : undefined;

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isRecordEntry = (entry) =>
  isPlainObject(entry) && Number.isInteger(entry.at) && entry.at >= 0 && Number.isInteger(entry.code);

/**
 * 静的な定義の名前から役割を返す。対象でなければ null。
 * 実装の定義（cc-sdd-implement-*）や他の名前、文字列でない値は null。
 */
export function roleOf(subagentType) {
  if (typeof subagentType !== "string") return null;
  const match = STATIC_NAME.exec(subagentType);
  return match ? match[1] : null;
}

/**
 * 記録ファイルの文字列を検証して読む。
 * now は現在時刻（整数のミリ秒）で、呼び出し側が渡す（部品は時計を読まない）。
 * 壊れた JSON・版が 1 でない・形が違う・整数でない値・不明な役割・
 * 未知の指揮役（claude・codex 以外）・未来の時刻（at > now）は ok:false。
 * 返す records は null プロトタイプのオブジェクト（__proto__ のキーで汚染されない）。
 */
export function parseRecords(text, now) {
  if (!Number.isInteger(now)) throw new TypeError("現在時刻（整数のミリ秒）が必要です");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  if (!isPlainObject(data) || data.version !== 1 || !isPlainObject(data.records)) {
    return { ok: false };
  }

  const records = Object.create(null);
  for (const source of Object.keys(data.records)) {
    if (!SOURCES.includes(source)) return { ok: false };
    const roles = data.records[source];
    if (!isPlainObject(roles)) return { ok: false };
    const copied = Object.create(null);
    for (const role of Object.keys(roles)) {
      if (!ROLES.includes(role)) return { ok: false };
      const entry = roles[role];
      if (!isRecordEntry(entry) || entry.at > now) return { ok: false };
      copied[role] = { at: entry.at, code: entry.code };
    }
    records[source] = copied;
  }
  return { ok: true, records };
}

/** { version: 1, records } を整形（インデント 2・末尾改行 1 つ）した文字列にする */
export function serializeRecords(records) {
  return `${JSON.stringify({ version: 1, records }, null, 2)}\n`;
}

/**
 * 記録に 1 件を書いた新しい記録を返す（引数は書き換えない）。
 * 同じ指揮役・同じ役割は置き換え、他の指揮役・他の役割は保つ。
 */
export function recordResult(records, from, role, entry) {
  if (!SOURCES.includes(from)) throw new TypeError(`指揮役が不正です: ${from}`);
  if (!ROLES.includes(role)) throw new TypeError(`役割が不正です: ${role}`);
  if (!isRecordEntry(entry)) throw new TypeError("記録の値（at・code）が不正です");

  const next = Object.create(null);
  if (records !== null && records !== undefined) {
    for (const source of Object.keys(records)) {
      const roles = Object.create(null);
      for (const key of Object.keys(records[source])) {
        roles[key] = { ...records[source][key] };
      }
      next[source] = roles;
    }
  }
  if (next[from] === undefined) next[from] = Object.create(null);
  next[from][role] = { at: entry.at, code: entry.code };
  return next;
}

/**
 * 起動の可否を判定する。claude の記録だけを見る。
 * - 記録なし・期限超過（30 分を超えた）→ 拒否（none）
 * - 最新が成功（code 0）で期限内 → 拒否（succeeded）
 * - 時刻が未来 → 判定できないので通す（indeterminate）
 * - 失敗（code 0 以外）で期限内 → 許可
 * 期限はちょうど 30 分を期限内として扱う。
 */
export function decideLaunch({ role, records, now }) {
  const entry = own(own(records, "claude"), role);
  if (entry === undefined) {
    return { allow: false, kind: "none", reason: messageDeny(role, "none") };
  }

  if (entry.at > now) {
    return { allow: true, indeterminate: true };
  }
  if (now - entry.at > WINDOW_MS) {
    return { allow: false, kind: "none", reason: messageDeny(role, "none") };
  }
  if (entry.code === 0) {
    return { allow: false, kind: "succeeded", reason: messageDeny(role, "succeeded") };
  }
  return { allow: true };
}

/**
 * 拒否の文面。
 * 1 行目: 結論、2 行目: 実行する委任のコマンド 1 件、3 行目: 戻れる条件。
 */
export function messageDeny(role, kind, action = "launch") {
  if (!ROLES.includes(role)) throw new TypeError(`役割が不正です: ${role}`);
  let conclusion;
  if (kind === "none") {
    conclusion = "調査・レビュー・デバッグは先に別の提供元へ委任してください。この定義は今は起動できません。";
  } else if (kind === "succeeded") {
    conclusion = "この役割の委任は成功しています。同じ提供元の定義へ流さず、もう一度別の提供元へ委任してください。";
  } else {
    throw new TypeError(`種類が不正です: ${kind}`);
  }
  if (action === "resume") {
    conclusion = conclusion.replace("この定義は今は起動できません", "この担当への再開は今はできません");
  } else if (action !== "launch") {
    throw new TypeError(`動作が不正です: ${action}`);
  }
  const command = `node .agent-hooks/cc-sdd-bootstrap/delegate.mjs --from claude --role ${role} --instructions <指示ファイル>`;
  const fallback = action === "resume"
    ? "委任が使えない（終了コードが 0 以外）ときだけ、この担当を再開できます。"
    : "委任が使えない（終了コードが 0 以外）ときだけ、この定義を起動できます。";
  return [conclusion, command, fallback].join("\n");
}

/** 記録ファイルの道筋。根（リポジトリの頂点）の sha256 で分ける */
export function recordPath(tmpdir, root) {
  const hash = createHash("sha256").update(root).digest("hex");
  return path.join(tmpdir, "cc-sdd-bootstrap-delegate", `${hash}.json`);
}

// ---- 起動済みの担当（agentId）の記録。再開（SendMessage）の判定に使う ----
// 担当ごとに 1 ファイル（<sha256(root)>.agents/<agentId>.json）。読み・更新・書きが無いので、並行しても識別子を失わない。

/** 担当の記録を残す期間（24 時間） */
export const AGENT_TTL_MS = 24 * 60 * 60 * 1000;

// ファイル名にしてよい識別子（道筋の走査を防ぐ）
const AGENT_ID = /^[A-Za-z0-9_-]{1,100}$/;
export const isAgentId = (id) => typeof id === "string" && AGENT_ID.test(id);

/** 担当の記録の置き場（ディレクトリ）。委任の記録と同じ階層 */
export function agentsDir(tmpdir, root) {
  const hash = createHash("sha256").update(root).digest("hex");
  return path.join(tmpdir, "cc-sdd-bootstrap-delegate", `${hash}.agents`);
}

/** 識別子の記録ファイルの道筋。識別子が不正なら null */
export function agentFile(dir, id) {
  return isAgentId(id) ? path.join(dir, `${id}.json`) : null;
}

/** 1 件の記録の文字列。{ version: 1, role, at }（インデント 2・末尾改行 1 つ） */
export function serializeAgent(role, at) {
  if (!ROLES.includes(role)) throw new TypeError(`役割が不正です: ${role}`);
  if (!Number.isInteger(at) || at < 0) throw new TypeError("時刻（整数のミリ秒）が必要です");
  return `${JSON.stringify({ version: 1, role, at }, null, 2)}\n`;
}

/**
 * 1 件の記録を検証して読む。壊れた JSON・版が 1 でない・不明な役割・整数でない時刻・
 * 未来の時刻（at > now）は ok:false。
 */
export function parseAgent(text, now) {
  if (!Number.isInteger(now)) throw new TypeError("現在時刻（整数のミリ秒）が必要です");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  if (!isPlainObject(data) || data.version !== 1 || !ROLES.includes(data.role)
    || !Number.isInteger(data.at) || data.at < 0 || data.at > now) return { ok: false };
  return { ok: true, role: data.role, at: data.at };
}

/**
 * 取り除くかどうかの判定に使う、記録の時刻を返す。形が記録でなければ null。
 * 未来の時刻でも値を返す（判定の途中で、別のプロセスが書いた新しい記録を、不正として消さないため）。
 */
export function agentTime(text) {
  try {
    const data = JSON.parse(text);
    return isPlainObject(data) && Number.isInteger(data.at) && data.at >= 0 ? data.at : null;
  } catch {
    return null;
  }
}

/**
 * 取り除く記録の名前を返す。entries は { name, at } の並び（at は記録の時刻。読めない記録・一時ファイルは、
 * 呼び出し側がファイルの更新時刻を入れる＝新しいものは残り、古いものだけ落ちる）。
 * 24 時間より古いものだけを落とす。件数の上限は設けない: 新しく書かれた記録は期限に当たらないので、
 * 並行する書き込みと取り除きが競合しない。
 */
export function planPrune(entries, now) {
  return entries
    .filter((entry) => !Number.isInteger(entry.at) || now - entry.at > AGENT_TTL_MS)
    .map((entry) => entry.name);
}
