// 共有設定 .cc-sdd-bootstrap/settings.json の読み書きと、役割別モデル表の確定。
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_MODELS, EFFORTS, ROLE_NAMES } from './roles.mjs';

export const CONFIG_FILE = '.cc-sdd-bootstrap/settings.json';
// 旧い置き場（ルート直下）。あれば読み、導入後に消す。
export const LEGACY_CONFIG_FILE = '.cc-sdd-bootstrap.json';
export const CONFIG_FORMAT = 1;
export const VENDORS = ['claude', 'codex'];
// cc-sdd 3.1.0 が受け付ける言語
export const LANGS = ['ja', 'en', 'zh-TW', 'zh', 'es', 'pt', 'de', 'fr', 'ru', 'it', 'ko', 'ar', 'el', 'vi'];

export class ConfigError extends Error {}

// 設定ファイルを読む。無ければ（旧い置き場も見て）null。壊れていれば ConfigError。
export async function readConfig(dir) {
  for (const file of [CONFIG_FILE, LEGACY_CONFIG_FILE]) {
    let text;
    try {
      text = await readFile(path.join(dir, file), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      throw e;
    }
    return parseConfig(text, file);
  }
  return null;
}

function parseConfig(text, file) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ConfigError(`${file} が JSON として読めません。内容を直すか、削除して再実行してください。`);
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new ConfigError(`${file} の最上位はオブジェクトにしてください。`);
  }
  if (json.format !== CONFIG_FORMAT) {
    throw new ConfigError(`${file} の format が ${CONFIG_FORMAT} ではありません（${JSON.stringify(json.format)}）。`);
  }
  return json;
}

// 書いた本文を返す（インストーラが、設定の変更を見分けるための印に使う）。
export async function writeConfig(dir, config) {
  const text = JSON.stringify(config, null, 2) + '\n';
  await mkdir(path.join(dir, path.dirname(CONFIG_FILE)), { recursive: true });
  await writeFile(path.join(dir, CONFIG_FILE), text);
  // 旧い置き場は、新しい場所へ読み替えたので消す
  try {
    await unlink(path.join(dir, LEGACY_CONFIG_FILE));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return text;
}

// コマンドライン指定 > 既存の設定 > 既定値 の順で、導入に使う設定を決める。
export function resolveSettings({ flags, existing }) {
  const agents = flags.agents ?? existing?.agents ?? [...VENDORS];
  const lang = flags.lang ?? existing?.ccSdd?.lang ?? 'ja';
  const overrides = existing?.models ?? {};

  if (!Array.isArray(agents) || agents.length === 0 || agents.some((a) => !VENDORS.includes(a))) {
    throw new ConfigError(`agents には ${VENDORS.join(' / ')} のいずれかを指定してください（指定値: ${JSON.stringify(agents)}）。`);
  }
  if (!LANGS.includes(lang)) {
    throw new ConfigError(`lang には ${LANGS.join(' / ')} のいずれかを指定してください（指定値: ${JSON.stringify(lang)}）。`);
  }
  const uniqueAgents = VENDORS.filter((v) => agents.includes(v));
  const agentGuard = flags.agentGuard ?? existing?.hooks?.agentGuard ?? true;
  const allow = existing?.hooks?.allowAgents ?? [];
  if (typeof agentGuard !== 'boolean') throw new ConfigError('hooks.agentGuard は true か false にしてください。');
  if (!Array.isArray(allow) || allow.some((a) => typeof a !== 'string')) throw new ConfigError('hooks.allowAgents は文字列の配列にしてください。');
  return { agents: uniqueAgents, lang, models: resolveModels(overrides), agentGuard };
}

// 既定の表に、設定の models（一部だけでよい）を重ねて、検査する。
export function resolveModels(overrides) {
  if (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new ConfigError('models はオブジェクトにしてください。');
  }
  const result = {};
  for (const vendor of VENDORS) {
    const vendorOverrides = overrides[vendor] ?? {};
    for (const role of Object.keys(vendorOverrides)) {
      if (!ROLE_NAMES.includes(role)) {
        throw new ConfigError(`models.${vendor} に未知の役割 "${role}" があります（使える役割: ${ROLE_NAMES.join(', ')}）。`);
      }
    }
    result[vendor] = {};
    for (const role of ROLE_NAMES) {
      const merged = { ...DEFAULT_MODELS[vendor][role], ...(vendorOverrides[role] ?? {}) };
      const where = `models.${vendor}.${role}`;
      if (typeof merged.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._\-\[\]]*$/.test(merged.model)) {
        throw new ConfigError(`${where}.model が不正です: ${JSON.stringify(merged.model)}`);
      }
      if (!EFFORTS[vendor].includes(merged.effort)) {
        throw new ConfigError(`${where}.effort が不正です: ${JSON.stringify(merged.effort)}（使える値: ${EFFORTS[vendor].join(', ')}）`);
      }
      result[vendor][role] = { model: merged.model, effort: merged.effort };
    }
  }
  return result;
}

// 書き出す設定。models は利用者が書いた上書き分だけを引き継ぐ（既定値は書かない）。
// bootstrap は、セッション開始のインストーラが取得する本ツールの場所と版（コミット）。
// 版は、実行中の本ツールの版（ref）が分かればそれ、分からなければ既存の値を引き継ぐ。
export function buildConfig({ settings, ccSddVersion, existing, source, ref }) {
  const config = {
    format: CONFIG_FORMAT,
    ccSdd: { version: ccSddVersion, lang: settings.lang },
    agents: settings.agents,
  };
  const bootstrap = { source: existing?.bootstrap?.source ?? source };
  const pinned = ref ?? existing?.bootstrap?.ref;
  if (pinned) bootstrap.ref = pinned;
  config.bootstrap = bootstrap;
  config.hooks = { agentGuard: settings.agentGuard };
  const allow = existing?.hooks?.allowAgents;
  if (Array.isArray(allow) && allow.length > 0) config.hooks.allowAgents = allow;
  const models = existing?.models;
  if (models && Object.keys(models).length > 0) config.models = models;
  return config;
}
