// コマンドライン入口。導入の流れ: 前提検査 → ステージング → 差分 → 検査 → 配置。
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig, ConfigError, LANGS, readConfig, resolveSettings, writeConfig } from './config.mjs';
import { appendExcludes } from './gitignore.mjs';
import { GUARD_PATH, planHooks, writeHooks } from './hooks.mjs';
import { DEFAULT_SOURCE, currentRef } from './self.mjs';
import { checkCodexModels, listCodexModels, ModelError } from './models.mjs';
import { addAgents, addCodexConfig, addDelegate, applyPatches, dropUpstreamCodexAgent, PatchError } from './overlay.mjs';
import { mergeFiles, placeFiles, PlaceError } from './place.mjs';
import { CC_SDD_VERSION, collectFiles, stageAll, StageError } from './stage.mjs';

const HELP = `cc-sdd-bootstrap — cc-sdd を、導入物の git 除外と役割別のモデル指定つきで導入する

使い方（導入先のリポジトリのルートで実行）:
  npx cc-sdd-bootstrap [--agents claude,codex] [--lang ja] [--dry-run]

オプション:
  --agents <一覧>  導入する対象（claude / codex をカンマ区切り）。既定は設定ファイルの値、なければ両方
  --lang <言語>    cc-sdd の言語（${LANGS.join(' / ')}）。既定は設定ファイルの値、なければ ja
  --dir <パス>     導入先（既定はカレントディレクトリ。git リポジトリのルートであること）
  --agent-guard    子の起動を止めるフックを入れる（既定。設定 hooks.agentGuard に残る）
  --no-agent-guard 子の起動を止めるフックを入れない（以前に入れたものは取り除かない）
  --dry-run        ステージングと検査まで行い、導入先には何も書かない
  -h, --help       このヘルプ

cc-sdd は固定版 ${CC_SDD_VERSION} を使う。設定は導入先の .cc-sdd-bootstrap/settings.json に残る。
導入先には、セッション開始のフックと、導入し直すインストーラ（.cc-sdd-bootstrap/install.mjs）も置かれる。`;

export class UsageError extends Error {}

const INSTALLER_PATH = '.cc-sdd-bootstrap/install.mjs';

// 導入済みの印（git 除外）。インストーラが、設定の変更を見分けるために読む。
async function writeMarker(dir, configText) {
  const digest = createHash('sha256').update(configText).digest('hex');
  await writeFile(path.join(dir, '.cc-sdd-bootstrap', 'installed.json'), `${JSON.stringify({ digest, at: new Date().toISOString() }, null, 2)}\n`);
}

export function parseArgs(argv) {
  const flags = { dir: '.', dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = (name) => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${name} には値が必要です。`);
      return v;
    };
    if (arg === '-h' || arg === '--help') flags.help = true;
    else if (arg === '--dry-run') flags.dryRun = true;
    else if (arg === '--agent-guard') flags.agentGuard = true;
    else if (arg === '--no-agent-guard') flags.agentGuard = false;
    else if (arg === '--agents') flags.agents = value(arg).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--lang') flags.lang = value(arg);
    else if (arg === '--dir') flags.dir = value(arg);
    else throw new UsageError(`未知のオプションです: ${arg}\n\n${HELP}`);
  }
  return flags;
}

// 導入先が git リポジトリのルートかを確かめる（.gitignore の行はルート基準の書き方のため）。
async function assertRepoRoot(dir) {
  const top = await new Promise((resolve, reject) => {
    execFile('git', ['rev-parse', '--show-toplevel'], { cwd: dir }, (err, stdout) => {
      if (err) reject(new UsageError(`${dir} は git リポジトリではありません。`));
      else resolve(stdout.trim());
    });
  });
  if ((await realpath(top)) !== (await realpath(dir))) {
    throw new UsageError(`git リポジトリのルート（${top}）で実行してください。`);
  }
}

// 配置したパスのうち、既に git で追跡されているものを返す（確認用。最大 5 件）。
async function trackedAmong(dir, paths) {
  const out = await new Promise((resolve) => {
    execFile('git', ['ls-files', '-z'], { cwd: dir, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : stdout));
  });
  const tracked = new Set(out.split('\0'));
  return paths.filter((p) => tracked.has(p)).sort().slice(0, 5);
}

// 書き換え表（patches/skills.json）を読む
const packageRoot = () => path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadPatches() {
  const file = path.join(packageRoot(), 'patches', 'skills.json');
  return JSON.parse(await readFile(file, 'utf8'));
}

// 依存（cc-sdd の実行・codex の一覧取得・出力）は差し替えられる（テスト用）。
export async function run(argv, deps = {}) {
  const { runner, listModels = listCodexModels, log = console.log, selfRef = currentRef(packageRoot()) } = deps;
  const flags = parseArgs(argv);
  if (flags.help) {
    log(HELP);
    return 0;
  }
  const dir = path.resolve(flags.dir);

  // 1 前提検査
  await assertRepoRoot(dir);
  const existing = await readConfig(dir);
  const settings = resolveSettings({ flags, existing });
  // Claude が指揮のときは Codex にレビューを任せるため、Codex のモデル名は常に確かめる
  const { warning, models: codexModels } = checkCodexModels(settings.models.codex, await listModels());
  settings.models.codex = codexModels; // 短い名前は正式名に解決済み
  if (warning) log(`注意: ${warning}`);

  // 2 ステージング（空の一時ディレクトリで cc-sdd を実行）
  log(`cc-sdd@${CC_SDD_VERSION} を実行します（${settings.agents.join(', ')} / ${settings.lang}）…`);
  const stageDirs = await stageAll({ agents: settings.agents, lang: settings.lang, runner });

  // 3 差分を重ねる / 4 検査（期待回数で見つからなければここで止まる）
  const patches = await loadPatches();
  const perVendor = {};
  for (const vendor of settings.agents) {
    const files = await collectFiles(stageDirs[vendor]);
    applyPatches(files, vendor, patches[vendor], settings.models);
    addAgents(files, vendor, settings.models[vendor]);
    if (vendor === 'codex') {
      dropUpstreamCodexAgent(files);
      addCodexConfig(files);
    }
    perVendor[vendor] = files;
  }
  const merged = mergeFiles(perVendor);
  addDelegate(merged, await readFile(path.join(packageRoot(), 'templates', 'delegate.mjs'), 'utf8'));
  merged.set(INSTALLER_PATH, Buffer.from(await readFile(path.join(packageRoot(), 'templates', 'install.mjs'), 'utf8'), 'utf8'));
  // フックの差し込み内容を先に計算する（既存の設定が壊れていれば、ここで止まり、何も書かない）
  const hookPlans = await planHooks(dir, settings.agents, { agentGuard: settings.agentGuard });
  if (settings.agentGuard) merged.set(GUARD_PATH, Buffer.from(await readFile(path.join(packageRoot(), 'templates', 'require-cc-sdd-agent.mjs'), 'utf8'), 'utf8'));

  if (flags.dryRun) {
    log(`dry-run: ${merged.size} 個のファイルを配置する予定です。導入先には何も書いていません。`);
    return 0;
  }

  // 5 配置（.gitignore を先に書いてから配置する）
  const added = await appendExcludes(dir, settings.agents);
  await placeFiles(dir, merged);
  await writeHooks(dir, hookPlans);
  const config = buildConfig({ settings, ccSddVersion: CC_SDD_VERSION, existing, source: DEFAULT_SOURCE, ref: selfRef });
  const configText = await writeConfig(dir, config);
  await writeMarker(dir, configText);

  log(`導入しました: ${merged.size} 個のファイルを配置しました。`);
  if (added.length > 0) log(`.gitignore に ${added.length} 行を追記しました。`);
  const tracked = await trackedAmong(dir, [...merged.keys()].filter((p) => p !== INSTALLER_PATH && p !== GUARD_PATH));
  if (tracked.length > 0) {
    // .gitignore は追跡済みのファイルを外せない。上書きした内容が git の変更として現れる。
    log(`注意: 次のファイルは既に git で追跡されているため、除外されず変更として現れます: ${tracked.join(', ')}`);
    log('      git に載せたくない場合は `git rm --cached -- <パス>` で追跡を外してください。');
  }
  if (settings.agents.includes('codex')) {
    log('Codex の権限設定 .codex/config.toml を書き込みました（通信を許可。既存の内容は置き換えました）。Codex は、プロジェクトを信頼するまで、この設定と子の定義を読み込みません。');
  }
  log(`セッション開始のフックを登録しました: ${hookPlans.map((p) => p.file).join(', ')}（既存のフックは残し、先頭に差し込みました）。`);
  if (!config.bootstrap.ref) log('注意: 本ツールの版（コミット）を特定できず、設定に bootstrap.ref を書けませんでした。他の環境での自動導入には、ref が必要です。');
  if (settings.agents.includes('codex')) log('Codex は、フックの承認（対話画面で許可）も必要です。');
  if (settings.agentGuard) log('子の起動を止めるフックも登録しました（役割別の定義以外の子は拒否されます。例外は settings.json の hooks.allowAgents。入れたくなければ --no-agent-guard）。');
  log('次のファイルはコミット対象です: .gitignore、.cc-sdd-bootstrap/settings.json、.cc-sdd-bootstrap/install.mjs、' + (settings.agentGuard ? '.cc-sdd-bootstrap/require-cc-sdd-agent.mjs、' : '') + hookPlans.map((p) => p.file).join('、') + '。導入物は git に載りません。');
  log('起動中のセッションがあれば、新しく開き直すとスキルと子の定義が読み込まれます。');
  return 0;
}

export async function main(argv) {
  try {
    process.exitCode = await run(argv);
  } catch (e) {
    const known = [UsageError, ConfigError, ModelError, StageError, PatchError, PlaceError].some((c) => e instanceof c);
    console.error(known ? `エラー: ${e.message}` : `予期しないエラー: ${e.stack ?? e}`);
    process.exitCode = 1;
  }
}
