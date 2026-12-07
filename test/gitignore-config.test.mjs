import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ConfigError, resolveModels, resolveSettings } from '../lib/config.mjs';
import { appendExcludes, excludeLines, mergeLines } from '../lib/gitignore.mjs';
import { checkCodexModels, ModelError } from '../lib/models.mjs';
import { mergeFiles, PlaceError } from '../lib/place.mjs';
import { DEFAULT_MODELS } from '../lib/roles.mjs';

test('除外行: steering と specs は含まない', () => {
  const lines = excludeLines(['claude', 'codex']);
  assert.ok(lines.includes('/CLAUDE.md') && lines.includes('/AGENTS.md'));
  assert.ok(!lines.some((l) => l.includes('steering') || l.includes('specs')));
  assert.deepEqual(excludeLines(['claude']).filter((l) => l.includes('codex') || l.includes('AGENTS')), []);
});

test('mergeLines: 足りない行だけ追記し、再実行しても増えない', () => {
  const wanted = ['/a/', '/b/'];
  const first = mergeLines('node_modules/', wanted);
  assert.equal(first.text, 'node_modules/\n/a/\n/b/\n');
  const second = mergeLines(first.text, wanted);
  assert.deepEqual(second.added, []);
  assert.equal(second.text, first.text);
  assert.deepEqual(mergeLines('/a/\n', wanted).added, ['/b/']);
});

test('appendExcludes: ファイルが無くても作り、2 回目は何も足さない', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ccb-gi-'));
  const added = await appendExcludes(dir, ['claude']);
  assert.ok(added.length > 0);
  const text = await readFile(path.join(dir, '.gitignore'), 'utf8');
  assert.deepEqual(await appendExcludes(dir, ['claude']), []);
  assert.equal(await readFile(path.join(dir, '.gitignore'), 'utf8'), text);
  await writeFile(path.join(dir, 'x'), '');
});

test('resolveModels: 一部だけ上書きでき、不正値は ConfigError', () => {
  const m = resolveModels({ claude: { review: { model: 'opus' } }, codex: { debug: { effort: 'high' } } });
  assert.deepEqual(m.claude.review, { model: 'opus', effort: 'medium' });
  assert.deepEqual(m.codex.debug, { model: 'gpt-6.2-sol', effort: 'high' });
  assert.deepEqual(m.claude.implement, DEFAULT_MODELS.claude.implement);
  assert.throws(() => resolveModels({ claude: { review: { effort: 'ultra' } } }), ConfigError); // ultra は Codex のみ
  assert.throws(() => resolveModels({ claude: { unknown: {} } }), /未知の役割/);
  assert.throws(() => resolveModels({ codex: { review: { model: 'a b' } } }), ConfigError);
});

test('resolveSettings: コマンドライン > 設定ファイル > 既定', () => {
  const existing = { agents: ['claude'], ccSdd: { lang: 'en' } };
  assert.deepEqual(resolveSettings({ flags: {}, existing }).agents, ['claude']);
  assert.equal(resolveSettings({ flags: {}, existing }).lang, 'en');
  assert.equal(resolveSettings({ flags: { lang: 'ko' }, existing }).lang, 'ko');
  assert.deepEqual(resolveSettings({ flags: {}, existing: null }).agents, ['claude', 'codex']);
  assert.throws(() => resolveSettings({ flags: { agents: ['gemini'] }, existing: null }), ConfigError);
  assert.throws(() => resolveSettings({ flags: { lang: 'xx' }, existing: null }), ConfigError);
});

test('checkCodexModels: 実在しないモデルは ModelError、一覧が無ければ警告のみ', () => {
  assert.throws(() => checkCodexModels(DEFAULT_MODELS.codex, ['gpt-6-luna']), ModelError);
  assert.ok(checkCodexModels(DEFAULT_MODELS.codex, null).warning);
  const all = [...new Set(Object.values(DEFAULT_MODELS.codex).map((m) => m.model))];
  assert.equal(checkCodexModels(DEFAULT_MODELS.codex, all).warning, null);
});

test('checkCodexModels: 短い名前は正式名に解決し、複数・該当なしは止める', () => {
  const avail = ['gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna', 'gpt-6.2-astra'];
  const m = { review: { model: 'sol', effort: 'medium' }, implement: { model: 'gpt-6-luna', effort: 'high' } };
  const r = checkCodexModels(m, avail);
  assert.equal(r.models.review.model, 'gpt-6.2-sol');
  assert.equal(r.models.review.effort, 'medium');
  assert.equal(r.models.implement.model, 'gpt-6-luna');
  assert.equal(checkCodexModels({ r: { model: 'luna', effort: 'low' } }, avail).models.r.model, 'gpt-6-luna');
  assert.throws(() => checkCodexModels({ review: { model: 'gpt', effort: 'low' } }, avail), /版が決まりません/);
  assert.throws(() => checkCodexModels({ review: { model: 'nova', effort: 'low' } }, avail), /該当なし/);
  assert.equal(checkCodexModels(m, null).models, m);
});

test('mergeFiles: 同一内容の共有パスは 1 つに、食い違いは PlaceError', () => {
  const a = new Map([['.kiro/x', Buffer.from('1')], ['CLAUDE.md', Buffer.from('c')]]);
  const b = new Map([['.kiro/x', Buffer.from('1')], ['AGENTS.md', Buffer.from('a')]]);
  assert.equal(mergeFiles({ claude: a, codex: b }).size, 3);
  const c = new Map([['.kiro/x', Buffer.from('2')]]);
  assert.throws(() => mergeFiles({ claude: a, codex: c }), PlaceError);
});
