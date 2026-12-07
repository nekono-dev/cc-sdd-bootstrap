import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, copyFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const GUARD = new URL('../templates/require-cc-sdd-agent.mjs', import.meta.url).pathname;

async function setup(allowAgents) {
  const dir = path.join(await mkdtemp(path.join(os.tmpdir(), 'ccb-guard-')), '.cc-sdd-bootstrap');
  await mkdir(dir);
  await copyFile(GUARD, path.join(dir, 'require-cc-sdd-agent.mjs'));
  if (allowAgents) await writeFile(path.join(dir, 'settings.json'), JSON.stringify({ hooks: { allowAgents } }));
  return path.join(dir, 'require-cc-sdd-agent.mjs');
}
const run = (script, input) => spawnSync(process.execPath, [script], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });

test('Claude: cc-sdd-<役割> は通し、それ以外の子は終了コード 2 で拒否する', async () => {
  const g = await setup();
  assert.equal(run(g, { tool_name: 'Agent', tool_input: { subagent_type: 'cc-sdd-review' } }).status, 0);
  assert.equal(run(g, { tool_name: 'Task', tool_input: { subagent_type: 'cc-sdd-author' } }).status, 0);
  const bad = run(g, { tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose' } });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /general-purpose/);
  assert.equal(run(g, { tool_name: 'Agent', tool_input: {} }).status, 2);
});

test('Codex: cc_sdd_<役割> は通し、それ以外は拒否する。子の起動以外のツールは対象外', async () => {
  const g = await setup();
  assert.equal(run(g, { tool_name: 'collaborationspawn_agent', tool_input: { agent_type: 'cc_sdd_investigate' } }).status, 0);
  assert.equal(run(g, { tool_name: 'collaborationspawn_agent', tool_input: { agent_type: 'worker' } }).status, 2);
  assert.equal(run(g, { tool_name: 'collaborationwait_agent', tool_input: { timeout_ms: 1 } }).status, 0);
  assert.equal(run(g, { tool_name: 'Bash', tool_input: { command: 'ls' } }).status, 0);
});

test('名前の形が合わない（Claude の子に _、Codex の子に -）ものは拒否する', async () => {
  const g = await setup();
  assert.equal(run(g, { tool_name: 'Agent', tool_input: { subagent_type: 'cc_sdd_review' } }).status, 2);
  assert.equal(run(g, { tool_name: 'collaborationspawn_agent', tool_input: { agent_type: 'cc-sdd-review' } }).status, 2);
});

test('settings.json の hooks.allowAgents にある名前は通す', async () => {
  const g = await setup(['Explore', 'my-agent']);
  assert.equal(run(g, { tool_name: 'Agent', tool_input: { subagent_type: 'Explore' } }).status, 0);
  assert.equal(run(g, { tool_name: 'Agent', tool_input: { subagent_type: 'other' } }).status, 2);
});

test('入力が読めなければ通す（フックの不具合で作業を止めない）', async () => {
  assert.equal(run(await setup(), '壊れた入力').status, 0);
});
