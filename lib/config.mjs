// 共有設定 .cc-sdd-bootstrap.json の読み書きと、役割別モデル表の確定。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_MODELS, EFFORTS, ROLE_NAMES } from './roles.mjs';

export const CONFIG_FILE = '.cc-sdd-bootstrap.json';
export const CONFIG_FORMAT = 1;
export const VENDORS = ['claude', 'codex'];
// cc-sdd 3.1.0 が受け付ける言語
export const LANGS = ['ja', 'en', 'zh-TW', 'zh', 'es', 'pt', 'de', 'fr', 'ru', 'it', 'ko', 'ar', 'el', 'vi'];

export class ConfigError extends Error {}

// 設定ファイルを読む。無ければ null。壊れていれば ConfigError。
export async function readConfig(dir) {
  let text;
  try {
    text = await readFile(path.join(dir, CONFIG_FILE), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ConfigError(`${CONFIG_FILE} が JSON として読めません。内容を直すか、削除して再実行してください。`);
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new ConfigError(`${CONFIG_FILE} の最上位はオブジェクトにしてください。`);
  }
  if (json.format !== CONFIG_FORMAT) {
    throw new ConfigError(`${CONFIG_FILE} の format が ${CONFIG_FORMAT} ではありません（${JSON.stringify(json.format)}）。`);
  }
  return json;
}

export async function writeConfig(dir, config) {
  await writeFile(path.join(dir, CONFIG_FILE), JSON.stringify(config, null, 2) + '\n');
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
  return { agents: uniqueAgents, lang, models: resolveModels(overrides) };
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
export function buildConfig({ settings, ccSddVersion, existing }) {
  const config = {
    format: CONFIG_FORMAT,
    ccSdd: { version: ccSddVersion, lang: settings.lang },
    agents: settings.agents,
  };
  const models = existing?.models;
  if (models && Object.keys(models).length > 0) config.models = models;
  return config;
}
