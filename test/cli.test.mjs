import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseArgs, run, UsageError } from '../lib/cli.mjs';

const patches = JSON.parse(await readFile(new URL('../patches/skills.json', import.meta.url), 'utf8'));
const ALL_CODEX_MODELS = ['gpt-6-luna', 'gpt-6.2-sol'];

async function put(root, rel, text) {
  await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await writeFile(path.join(root, rel), text);
}

// cc-sdd の代わりに、書き換え表の目印を含む最小の生成物を作る偽の実行役
async function fakeRunner({ cwd, flag }) {
  const vendor = flag === '--claude-skills' ? 'claude' : 'codex';
  const skillsRoot = vendor === 'claude' ? '.claude/skills' : '.agents/skills';
  await put(cwd, vendor === 'claude' ? 'CLAUDE.md' : 'AGENTS.md', `cc-sdd 標準 (${vendor})\n`);
  await put(cwd, '.kiro/settings/templates/specs/design.md', 'テンプレート\n');
  await put(cwd, `${skillsRoot}/kiro-impl/SKILL.md`, '# impl\n');
  if (vendor === 'codex') await put(cwd, '.codex/agents/spec-reviewer.toml', 'name = "spec-reviewer"\n');
  const bySkill = new Map();
  for (const p of patches[vendor]) bySkill.set(p.skill, `${bySkill.get(p.skill) ?? '# skill\n'}\n${p.find}\n`);
  for (const [skill, body] of bySkill) {
    const prev = skill === 'kiro-impl' ? '# impl\n' : '';
    await put(cwd, `${skillsRoot}/${skill}/SKILL.md`, prev + body);
  }
}

async function newRepo() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ccb-cli-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

const REF = 'a'.repeat(40);
const deps = (runner = fakeRunner) => ({ runner, listModels: async () => ALL_CODEX_MODELS, log: () => {}, selfRef: REF });
const exists = (dir, rel) => access(path.join(dir, rel)).then(() => true, () => false);

test('導入: 配置・除外・設定が揃い、git status に導入物が出ない', async () => {
  const dir = await newRepo();
  assert.equal(await run(['--dir', dir], deps()), 0);
  assert.ok(await exists(dir, '.claude/agents/cc-sdd-review.md'));
  assert.ok(await exists(dir, '.codex/agents/cc_sdd_review.toml'));
  assert.ok(!(await exists(dir, '.codex/agents/spec-reviewer.toml')), '上流の spec-reviewer は配置しない');
  assert.ok(await exists(dir, '.cc-sdd-bootstrap/delegate.mjs'), '委任の実行ファイルを配置する');
  assert.match(await readFile(path.join(dir, '.codex/config.toml'), 'utf8'), /network_access = true/);
  assert.match(await readFile(path.join(dir, '.gitignore'), 'utf8'), /^\/\.cc-sdd-bootstrap\/\*$/m);
  const status = execFileSync('git', ['status', '--short', '-uall'], { cwd: dir, encoding: 'utf8' }).trim().split('\n').sort();
  assert.deepEqual(status, ['?? .cc-sdd-bootstrap/install.mjs', '?? .cc-sdd-bootstrap/require-cc-sdd-agent.mjs', '?? .cc-sdd-bootstrap/settings.json', '?? .claude/settings.json', '?? .codex/hooks.json', '?? .gitignore']);
  const config = JSON.parse(await readFile(path.join(dir, '.cc-sdd-bootstrap/settings.json'), 'utf8'));
  assert.deepEqual(config, {
    format: 1,
    ccSdd: { version: '3.1.0', lang: 'ja' },
    agents: ['claude', 'codex'],
    bootstrap: { source: 'github:nekono-dev/cc-sdd-bootstrap', ref: REF },
    hooks: { agentGuard: true },
  });
  assert.ok(await exists(dir, '.cc-sdd-bootstrap/installed.json'), '導入済みの印を書く');
});

test('既存の CLAUDE.md・AGENTS.md は無条件で置き換えられ、除外される', async () => {
  const dir = await newRepo();
  await writeFile(path.join(dir, 'CLAUDE.md'), '利用者のメモ');
  await writeFile(path.join(dir, 'AGENTS.md'), '利用者のメモ');
  await run(['--dir', dir], deps());
  assert.match(await readFile(path.join(dir, 'CLAUDE.md'), 'utf8'), /cc-sdd 標準 \(claude\)/);
  assert.match(await readFile(path.join(dir, 'AGENTS.md'), 'utf8'), /cc-sdd 標準 \(codex\)/);
  const ignored = execFileSync('git', ['check-ignore', 'CLAUDE.md', 'AGENTS.md'], { cwd: dir, encoding: 'utf8' });
  assert.match(ignored, /CLAUDE\.md[\s\S]*AGENTS\.md/);
});

test('追跡済みの CLAUDE.md は上書きされ、除外されない旨が警告される', async () => {
  const dir = await newRepo();
  await writeFile(path.join(dir, 'CLAUDE.md'), '利用者のメモ');
  execFileSync('git', ['add', 'CLAUDE.md'], { cwd: dir });
  const lines = [];
  await run(['--dir', dir], { ...deps(), log: (l) => lines.push(l) });
  assert.ok(lines.some((l) => l.includes('既に git で追跡されている') && l.includes('CLAUDE.md')));
  assert.match(await readFile(path.join(dir, 'CLAUDE.md'), 'utf8'), /cc-sdd 標準 \(claude\)/);
});

test('--agents claude: Codex 側は作られない。2 回目の実行で設定が引き継がれる', async () => {
  const dir = await newRepo();
  await run(['--dir', dir, '--agents', 'claude', '--lang', 'en'], deps());
  assert.ok(!(await exists(dir, 'AGENTS.md')) && !(await exists(dir, '.agents')));
  await run(['--dir', dir], deps());
  const config = JSON.parse(await readFile(path.join(dir, '.cc-sdd-bootstrap/settings.json'), 'utf8'));
  assert.deepEqual(config.agents, ['claude']);
  assert.equal(config.ccSdd.lang, 'en');
});

test('設定の models 上書きが子の定義に反映される', async () => {
  const dir = await newRepo();
  await writeFile(path.join(dir, '.cc-sdd-bootstrap.json'), JSON.stringify({ format: 1, models: { claude: { review: { model: 'opus', effort: 'high' } } } }));
  await run(['--dir', dir], deps());
  assert.match(await readFile(path.join(dir, '.claude/agents/cc-sdd-review.md'), 'utf8'), /model: opus\neffort: high/);
});

test('失敗時は導入先に何も書かない（目印が見つからない場合）', async () => {
  const dir = await newRepo();
  const broken = async (args) => {
    await fakeRunner(args);
    await put(args.cwd, `${args.flag === '--claude-skills' ? '.claude/skills' : '.agents/skills'}/kiro-impl/SKILL.md`, '目印なし');
  };
  await assert.rejects(run(['--dir', dir], deps(broken)), /目印/);
  assert.deepEqual(execFileSync('git', ['status', '--short'], { cwd: dir, encoding: 'utf8' }), '');
});

test('Codex のモデルが実在しなければ、cc-sdd を実行する前に止まる', async () => {
  const dir = await newRepo();
  let called = false;
  const d = { ...deps(async () => { called = true; }), listModels: async () => ['other'] };
  await assert.rejects(run(['--dir', dir], d), /モデル名を決められません/);
  assert.equal(called, false);
});

test('--dry-run: 何も書かない', async () => {
  const dir = await newRepo();
  await run(['--dir', dir, '--dry-run'], deps());
  assert.deepEqual(execFileSync('git', ['status', '--short'], { cwd: dir, encoding: 'utf8' }), '');
});

test('git リポジトリでない・ルートでない場所では UsageError', async () => {
  const plain = await mkdtemp(path.join(os.tmpdir(), 'ccb-plain-'));
  await assert.rejects(run(['--dir', plain], deps()), UsageError);
  const repo = await newRepo();
  await mkdir(path.join(repo, 'sub'));
  await assert.rejects(run(['--dir', path.join(repo, 'sub')], deps()), /ルート/);
});

test('parseArgs: 未知のオプションと値の欠落', () => {
  assert.throws(() => parseArgs(['--nope']), UsageError);
  assert.throws(() => parseArgs(['--lang']), UsageError);
  assert.deepEqual(parseArgs(['--agents', 'claude, codex']).agents, ['claude', 'codex']);
});

test('旧い置き場の設定（ルートの .cc-sdd-bootstrap.json）は読み替えて、削除する', async () => {
  const dir = await newRepo();
  await writeFile(path.join(dir, '.cc-sdd-bootstrap.json'), JSON.stringify({ format: 1, agents: ['claude'] }));
  await run(['--dir', dir], deps());
  assert.ok(!(await exists(dir, '.cc-sdd-bootstrap.json')));
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, '.cc-sdd-bootstrap/settings.json'), 'utf8')).agents, ['claude']);
});

test('フック: 既存のフックを残し、SessionStart の先頭へ 1 件だけ入れる。再実行しても増えない', async () => {
  const dir = await newRepo();
  const mine = { hooks: [{ type: 'command', command: 'echo mine' }] };
  await put(dir, '.claude/settings.json', JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { SessionStart: [mine], PreToolUse: [{ matcher: 'Bash', hooks: [] }] } }));
  await run(['--dir', dir], deps());
  await run(['--dir', dir], deps());
  const claude = JSON.parse(await readFile(path.join(dir, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(claude.permissions, { allow: ['Bash(ls)'] });
  assert.equal(claude.hooks.PreToolUse.length, 2); // 利用者の 1 件 + 子の起動を止めるフック
  assert.equal(claude.hooks.PreToolUse[0].matcher, 'Agent|Task');
  assert.equal(claude.hooks.PreToolUse[1].matcher, 'Bash');
  assert.equal(claude.hooks.SessionStart.length, 2);
  assert.match(claude.hooks.SessionStart[0].hooks[0].command, /\.cc-sdd-bootstrap\/install\.mjs" session-start --tool claude/);
  assert.deepEqual(claude.hooks.SessionStart[1], mine);
  const codex = JSON.parse(await readFile(path.join(dir, '.codex/hooks.json'), 'utf8'));
  assert.equal(codex.hooks.SessionStart.length, 1);
});

test('フック: 既存の設定が壊れていれば、何も書かずに止まる', async () => {
  const dir = await newRepo();
  await put(dir, '.claude/settings.json', '{ 壊れた');
  await assert.rejects(run(['--dir', dir], deps()), /JSON として読めません/);
  assert.ok(!(await exists(dir, '.cc-sdd-bootstrap/delegate.mjs')));
  assert.equal(await readFile(path.join(dir, '.claude/settings.json'), 'utf8'), '{ 壊れた');
});

test('--no-agent-guard: 子の起動を止めるフックとスクリプトを入れない。選択は設定に残り、再導入でも引き継がれる', async () => {
  const dir = await newRepo();
  await run(['--dir', dir, '--no-agent-guard'], deps());
  assert.ok(!(await exists(dir, '.cc-sdd-bootstrap/require-cc-sdd-agent.mjs')));
  const claude = JSON.parse(await readFile(path.join(dir, '.claude/settings.json'), 'utf8'));
  assert.equal(claude.hooks.PreToolUse, undefined);
  assert.ok(claude.hooks.SessionStart); // インストーラのフックは入る
  await run(['--dir', dir], deps());
  assert.equal(JSON.parse(await readFile(path.join(dir, '.cc-sdd-bootstrap/settings.json'), 'utf8')).hooks.agentGuard, false);
  assert.ok(!(await exists(dir, '.cc-sdd-bootstrap/require-cc-sdd-agent.mjs')));
  await run(['--dir', dir, '--agent-guard'], deps());
  assert.ok(await exists(dir, '.cc-sdd-bootstrap/require-cc-sdd-agent.mjs'));
});

test('--no-agent-guard にしても、以前に入れたものは取り除かない', async () => {
  const dir = await newRepo();
  await run(['--dir', dir], deps());
  await run(['--dir', dir, '--no-agent-guard'], deps());
  assert.ok(await exists(dir, '.cc-sdd-bootstrap/require-cc-sdd-agent.mjs'));
  assert.ok(JSON.parse(await readFile(path.join(dir, '.claude/settings.json'), 'utf8')).hooks.PreToolUse);
});
