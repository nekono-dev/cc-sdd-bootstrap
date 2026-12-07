// セッション開始のフック（インストーラの起動）を、既存のフック設定へ機械的に差し込む。
// 利用者の既存のフックは消さず、SessionStart の先頭（最初に実行される位置）へ 1 件だけ入れる。
// 自分の項目はコマンドの文字列で見分け、再実行しても増えない（先頭の同じ位置に置き直す）。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ConfigError } from './config.mjs';

export const INSTALLER_PATH = '.cc-sdd-bootstrap/install.mjs';
export const GUARD_PATH = '.cc-sdd-bootstrap/require-cc-sdd-agent.mjs';

// 登録するフック。marker は、コマンドの中の自分の印（見分けと取り除きに使う）。
const HOOKS = {
  claude: {
    file: '.claude/settings.json',
    install: { event: 'SessionStart', marker: INSTALLER_PATH, timeout: 600, // 初回は cc-sdd の取得と導入があるため長めにする
      command: `node "$CLAUDE_PROJECT_DIR/${INSTALLER_PATH}" session-start --tool claude` },
    guard: { event: 'PreToolUse', marker: GUARD_PATH, timeout: 10, matcher: 'Agent|Task',
      command: `node "$CLAUDE_PROJECT_DIR/${GUARD_PATH}"` },
  },
  codex: {
    file: '.codex/hooks.json',
    install: { event: 'SessionStart', marker: INSTALLER_PATH, timeout: 600,
      command: `node "$(git rev-parse --show-toplevel)/${INSTALLER_PATH}" session-start --tool codex` },
    guard: { event: 'PreToolUse', marker: GUARD_PATH, timeout: 10,
      command: `node "$(git rev-parse --show-toplevel)/${GUARD_PATH}"` },
  },
};

const isOwn = (entry, marker) =>
  Array.isArray(entry?.hooks) && entry.hooks.some((h) => typeof h?.command === 'string' && h.command.includes(marker));

// 既存の本文（無ければ null）に、フックを差し込んだ本文を返す。自分の項目は置き直し（増えない）、他は残す。
// 形が想定と違えば ConfigError（上書きしない）。
export function mergeHook(text, file, spec) {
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
  const list = json.hooks[spec.event] ?? [];
  if (!Array.isArray(list)) throw new ConfigError(`${file} の hooks.${spec.event} は配列にしてください。`);
  const others = list.filter((e) => !isOwn(e, spec.marker));
  const entry = { hooks: [{ type: 'command', command: spec.command, timeout: spec.timeout }] };
  if (spec.matcher) entry.matcher = spec.matcher;
  json.hooks[spec.event] = [entry, ...others]; // 最初に実行される位置へ
  return `${JSON.stringify(json, null, 2)}\n`;
}

// 導入先ごとに、書き込む内容を先に計算する（失敗はここで起きる。まだ何も書かない）。
// インストーラのフックは常に入れる。子の起動を止めるフック（guard）は agentGuard が true のときだけ入れる。
// false のときは何もしない（以前に入れたものを取り除くこともしない）。
export async function planHooks(dir, agents, { agentGuard }) {
  const plans = [];
  for (const agent of agents) {
    const { file, install, guard } = HOOKS[agent];
    let text = null;
    try {
      text = await readFile(path.join(dir, file), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    let merged = mergeHook(text, file, install);
    if (agentGuard) merged = mergeHook(merged, file, guard);
    plans.push({ file, text: merged });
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
