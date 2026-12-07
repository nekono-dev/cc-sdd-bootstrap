import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const INSTALLER = new URL('../templates/install.mjs', import.meta.url).pathname;
const REF = 'b'.repeat(40);

// 導入先を作る。偽の npx は、受け取った引数を記録し、指定の終了コードで終わる。
async function setup({ settings, marker, skills = true, npxExit = 0 }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ccb-inst-'));
  const dir = path.join(root, '.cc-sdd-bootstrap');
  await mkdir(dir, { recursive: true });
  await copyFile(INSTALLER, path.join(dir, 'install.mjs'));
  const text = settings === undefined ? null : JSON.stringify(settings, null, 2);
  if (text !== null) await writeFile(path.join(dir, 'settings.json'), text);
  if (marker === 'ok') await writeFile(path.join(dir, 'installed.json'), JSON.stringify({ digest: createHash('sha256').update(text).digest('hex') }));
  if (skills) {
    await mkdir(path.join(root, '.claude/skills/kiro-impl'), { recursive: true });
    await writeFile(path.join(root, '.claude/skills/kiro-impl/SKILL.md'), '#');
  }
  const bin = path.join(root, 'bin');
  await mkdir(bin);
  const npx = path.join(bin, 'npx');
  await writeFile(npx, `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(path.join(root, 'npx.log'))}, process.argv.slice(2).join(' ') + '\\n');\nconsole.error('npx 失敗の出力');\nprocess.exit(${npxExit});\n`);
  await chmod(npx, 0o755);
  return { root, bin };
}

const run = ({ root, bin }) => spawnSync(process.execPath, [path.join(root, '.cc-sdd-bootstrap/install.mjs'), 'session-start', '--tool', 'claude'], {
  cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
});
const npxLog = (root) => readFile(path.join(root, 'npx.log'), 'utf8').catch(() => '');
const SETTINGS = { format: 1, agents: ['claude'], bootstrap: { source: 'github:x/y', ref: REF } };

test('未導入: 固定の版で npx を実行し、開き直しを促す JSON を出す。終了コードは 0', async () => {
  const env = await setup({ settings: SETTINGS, skills: false });
  const r = run(env);
  assert.equal(r.status, 0);
  assert.equal((await npxLog(env.root)).trim(), `--yes github:x/y#${REF.slice(0, 12)}`);
  const out = JSON.parse(r.stdout);
  assert.match(out.systemMessage, /quit and reopen/);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
});

test('導入済み（設定が変わっていない・導入物がある）: 何もしない', async () => {
  const env = await setup({ settings: SETTINGS, marker: 'ok' });
  const r = run(env);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(await npxLog(env.root), '');
});

test('設定が変わった・導入物が消えた: 導入し直す', async () => {
  const changed = await setup({ settings: SETTINGS, marker: 'ok' });
  await writeFile(path.join(changed.root, '.cc-sdd-bootstrap/settings.json'), JSON.stringify({ ...SETTINGS, agents: ['claude', 'codex'] }));
  run(changed);
  assert.match(await npxLog(changed.root), /--yes/);
  const gone = await setup({ settings: SETTINGS, marker: 'ok', skills: false });
  run(gone);
  assert.match(await npxLog(gone.root), /--yes/);
});

test('ref が無ければ導入せず、手動の案内を出す', async () => {
  const env = await setup({ settings: { format: 1, agents: ['claude'] }, skills: false });
  const r = run(env);
  assert.equal(r.status, 0);
  assert.equal(await npxLog(env.root), '');
  assert.match(JSON.parse(r.stdout).systemMessage, /bootstrap\.ref/);
});

test('npx が失敗しても終了コードは 0。失敗を知らせる', async () => {
  const env = await setup({ settings: SETTINGS, skills: false, npxExit: 1 });
  const r = run(env);
  assert.equal(r.status, 0);
  assert.match(JSON.parse(r.stdout).systemMessage, /installation failed/);
});

test('設定が無い（導入先ではない）・設定が壊れている: セッションを止めない', async () => {
  const none = await setup({ settings: undefined });
  assert.equal(run(none).status, 0);
  const broken = await setup({ settings: SETTINGS });
  await writeFile(path.join(broken.root, '.cc-sdd-bootstrap/settings.json'), '{壊れ');
  const r = run(broken);
  assert.equal(r.status, 0);
  assert.match(JSON.parse(r.stdout).systemMessage, /installer failed/);
});
