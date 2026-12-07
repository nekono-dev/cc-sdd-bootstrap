import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const SCRIPT = new URL('../templates/delegate.mjs', import.meta.url).pathname;

// 偽の codex / claude を PATH の先頭に置く。引数と標準入力を記録し、指定の終了コードで終わる。
async function setup({ exit = 0, only = ['codex', 'claude'] } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ccb-delegate-'));
  const bin = path.join(dir, 'bin');
  await mkdir(bin);
  for (const name of only) {
    const file = path.join(bin, name);
    await writeFile(
      file,
      `#!${process.execPath}
if (process.argv[2] === '--version') process.exit(0);
const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(path.join(dir, `${name}.args`))}, JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(${JSON.stringify(path.join(dir, `${name}.stdin`))}, fs.readFileSync(0, 'utf8'));
const o = process.argv.indexOf('--output-last-message');
if (o > 0) {
  console.log('経過の長い出力（返さないこと）');
  fs.writeFileSync(process.argv[o + 1], '最後の返答');
} else console.log('レビュー結果');
process.exit(${exit});
`,
    );
    await chmod(file, 0o755);
  }
  const instructions = path.join(dir, 'prompt.md');
  await writeFile(instructions, 'レビューしてください\n');
  return { dir, instructions, bin };
}

function run(ctx, args, env = {}) {
  // 偽の CLI だけが見える PATH（node 自身は絶対パスで呼ぶ）
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ctx.dir,
    encoding: 'utf8',
    env: { PATH: ctx.bin, HOME: ctx.dir, ...env },
  });
}

const base = (ctx, to, model = 'm1', effort = 'medium') => ['--to', to, '--model', model, '--effort', effort, '--instructions', ctx.instructions];

test('codex へ委任: 読み取り専用で起動し、指示を標準入力で渡し、結果を標準出力に返す', async () => {
  const ctx = await setup();
  const r = run(ctx, base(ctx, 'codex', 'gpt-6.2-sol'));
  assert.equal(r.status, 0, r.stderr);
  // 経過の出力は返さず、最後の返答だけを返す
  assert.equal(r.stdout.trim(), '最後の返答');
  const args = JSON.parse(await readFile(path.join(ctx.dir, 'codex.args'), 'utf8'));
  assert.deepEqual(args.slice(0, 5), ['-a', 'never', 'exec', '--sandbox', 'read-only']);
  assert.ok(args.includes('gpt-6.2-sol') && args.includes('model_reasoning_effort="medium"'));
  assert.equal(await readFile(path.join(ctx.dir, 'codex.stdin'), 'utf8'), 'レビューしてください\n');
});

test('claude へ委任: 書き込み系の道具は許可せず、git の読み取りだけ許可する', async () => {
  const ctx = await setup();
  const r = run(ctx, base(ctx, 'claude', 'sonnet'), { CLAUDECODE: '1' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /レビュー結果/);
  const args = JSON.parse(await readFile(path.join(ctx.dir, 'claude.args'), 'utf8'));
  assert.ok(args.includes('-p') && args.includes('sonnet'));
  const allowed = args[args.indexOf('--allowedTools') + 1];
  assert.match(allowed, /Bash\(git diff:\*\)/);
  assert.doesNotMatch(allowed, /Write|Edit/);
});

test('相手の CLI が無ければ終了コード 3 で止まる（呼び出し側は自分でレビューする）', async () => {
  const ctx = await setup({ only: ['claude'] });
  const r = run(ctx, base(ctx, 'codex'));
  assert.equal(r.status, 3);
  assert.match(r.stderr, /cannot run codex/);
});

test('相手の CLI が失敗したら終了コード 3', async () => {
  const ctx = await setup({ exit: 1 });
  const r = run(ctx, base(ctx, 'codex'));
  assert.equal(r.status, 3);
  assert.match(r.stderr, /exit code 1/);
});

test('委任された子からの再委任は拒否する', async () => {
  const ctx = await setup();
  const r = run(ctx, base(ctx, 'codex'), { CC_SDD_BOOTSTRAP_DELEGATED: '1' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /must not delegate again/);
});

test('引数の誤りと指示のファイルが無い場合は終了コード 3', async () => {
  const ctx = await setup();
  assert.equal(run(ctx, ['--to', 'gemini', '--model', 'x', '--effort', 'low', '--instructions', ctx.instructions]).status, 3);
  assert.equal(run(ctx, ['--to', 'codex', '--model', 'a b', '--effort', 'low', '--instructions', ctx.instructions]).status, 3);
  assert.equal(run(ctx, ['--to', 'codex', '--model', 'x', '--effort', 'low', '--instructions', '/no/such/file']).status, 3);
});
