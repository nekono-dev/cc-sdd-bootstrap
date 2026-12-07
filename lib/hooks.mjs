// セッション開始のフック（インストーラの起動）を、既存のフック設定へ機械的に差し込む。
// 利用者の既存のフックは消さず、SessionStart の先頭（最初に実行される位置）へ 1 件だけ入れる。
// 自分の項目はコマンドの文字列で見分け、再実行しても増えない（先頭の同じ位置に置き直す）。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ConfigError } from './config.mjs';

export const INSTALLER_PATH = '.cc-sdd-bootstrap/install.mjs';

export const HOOK_TARGETS = {
  claude: {
    file: '.claude/settings.json',
    command: `node "$CLAUDE_PROJECT_DIR/${INSTALLER_PATH}" session-start --tool claude`,
  },
  codex: {
    file: '.codex/hooks.json',
    command: `node "$(git rev-parse --show-toplevel)/${INSTALLER_PATH}" session-start --tool codex`,
  },
};

const TIMEOUT_SECONDS = 600; // 初回は cc-sdd の取得と導入があるため長めにする

const isOwn = (entry) =>
  Array.isArray(entry?.hooks) && entry.hooks.some((h) => typeof h?.command === 'string' && h.command.includes(INSTALLER_PATH));

// 既存の本文（無ければ null）に、フックを差し込んだ本文を返す。形が想定と違えば ConfigError（上書きしない）。
export function mergeHook(text, { file, command }) {
  let json = {};
  if (text !== null && text.trim() !== '') {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ConfigError(`${file} が JSON として読めません。内容を直してから再実行してください（フックの登録のため、書き換えを行いません）。`);
    }
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new ConfigError(`${file} の最上位はオブジェクトにしてください。`);
  }
  if (json.hooks === undefined) json.hooks = {};
  if (json.hooks === null || typeof json.hooks !== 'object' || Array.isArray(json.hooks)) {
    throw new ConfigError(`${file} の hooks はオブジェクトにしてください。`);
  }
  if (json.hooks.SessionStart === undefined) json.hooks.SessionStart = [];
  if (!Array.isArray(json.hooks.SessionStart)) {
    throw new ConfigError(`${file} の hooks.SessionStart は配列にしてください。`);
  }
  const others = json.hooks.SessionStart.filter((e) => !isOwn(e));
  json.hooks.SessionStart = [{ hooks: [{ type: 'command', command, timeout: TIMEOUT_SECONDS }] }, ...others];
  return `${JSON.stringify(json, null, 2)}\n`;
}

// 導入先ごとに、書き込む内容を先に計算する（失敗はここで起きる。まだ何も書かない）。
export async function planHooks(dir, agents) {
  const plans = [];
  for (const agent of agents) {
    const target = HOOK_TARGETS[agent];
    let text = null;
    try {
      text = await readFile(path.join(dir, target.file), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    plans.push({ file: target.file, text: mergeHook(text, target), changed: true });
  }
  return plans;
}

export async function writeHooks(dir, plans) {
  for (const p of plans) {
    const dest = path.join(dir, p.file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, p.text);
  }
}
