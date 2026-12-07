// ステージング: 空の一時ディレクトリで cc-sdd の固定版を実行し、生成物を集める。
import { execFile } from 'node:child_process';
import { access, mkdtemp, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// 本ツールが対応づけている cc-sdd の版。版を上げるときは patches/skills.json を見直す。
export const CC_SDD_VERSION = '3.1.0';

export class StageError extends Error {}

const AGENT_FLAGS = { claude: '--claude-skills', codex: '--codex-skills' };

// 実行後に必ず存在するはずのファイル（欠けていれば cc-sdd 側の失敗とみなす）
const EXPECTED = {
  claude: ['CLAUDE.md', '.claude/skills/kiro-impl/SKILL.md', '.kiro/settings/templates/specs/design.md'],
  codex: ['AGENTS.md', '.agents/skills/kiro-impl/SKILL.md', '.codex/agents/spec-reviewer.toml', '.kiro/settings/templates/specs/design.md'],
};

// cc-sdd を実行する既定の実装。overwrite は force が必須
//（skip だと未作成のファイルまで飛ばされることを実機で確認済み）。
export function runCcSdd({ cwd, flag, lang, version = CC_SDD_VERSION }) {
  const args = ['--yes', `cc-sdd@${version}`, flag, '--lang', lang, '--overwrite', 'force', '--yes'];
  return new Promise((resolve, reject) => {
    execFile('npx', args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 300_000 }, (err, stdout, stderr) => {
      if (err) {
        reject(new StageError(`cc-sdd の実行に失敗しました（${flag}）: ${err.message}\n${stderr || stdout}`));
      } else {
        resolve();
      }
    });
  });
}

// vendor ごとに空の一時ディレクトリで cc-sdd を実行し、{ vendor: ディレクトリ } を返す。
export async function stageAll({ agents, lang, runner = runCcSdd, version = CC_SDD_VERSION }) {
  const dirs = {};
  for (const vendor of agents) {
    const cwd = await mkdtemp(path.join(os.tmpdir(), `cc-sdd-bootstrap-${vendor}-`));
    await runner({ cwd, flag: AGENT_FLAGS[vendor], lang, version });
    for (const rel of EXPECTED[vendor]) {
      try {
        await access(path.join(cwd, rel));
      } catch {
        throw new StageError(`cc-sdd の生成物に ${rel} がありません（${vendor}）。cc-sdd@${version} の出力が想定と異なります。`);
      }
    }
    dirs[vendor] = cwd;
  }
  return dirs;
}

// ディレクトリ配下の全ファイルを { 相対パス(/区切り): Buffer } で返す。
export async function collectFiles(root) {
  const files = new Map();
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) files.set(path.relative(root, full).split(path.sep).join('/'), await readFile(full));
    }
  }
  await walk(root);
  return files;
}
