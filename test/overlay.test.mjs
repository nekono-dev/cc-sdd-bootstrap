import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { WORK_RULE, addAgents, addCodexConfig, applyPatches, PatchError, renderClaudeAgent, renderCodexAgent } from '../lib/overlay.mjs';
import { DEFAULT_MODELS, ROLE_NAMES } from '../lib/roles.mjs';

const patches = JSON.parse(await readFile(new URL('../patches/skills.json', import.meta.url), 'utf8'));
const SKILL_ROOT = { claude: '.claude/skills', codex: '.agents/skills' };

// 書き換え表の目印を 1 回ずつ含む SKILL.md を、表から組み立てる（上流の文面には依存しない）
function fixture(vendor, { dupe = false, skip = null } = {}) {
  const bodies = new Map();
  patches[vendor].forEach((p, i) => {
    if (i === skip) return;
    const rel = `${SKILL_ROOT[vendor]}/${p.skill}/SKILL.md`;
    const prev = bodies.get(rel) ?? '# skill\n';
    bodies.set(rel, `${prev}\n${p.find}\n${dupe ? p.find + '\n' : ''}tail\n`);
  });
  return new Map([...bodies].map(([k, v]) => [k, Buffer.from(v)]));
}

test('Claude の書き換え: 全箇所に役割別の定義名が入る', () => {
  const files = fixture('claude');
  applyPatches(files, 'claude', patches.claude);
  const impl = files.get('.claude/skills/kiro-impl/SKILL.md').toString();
  assert.match(impl, /subagent_type: cc-sdd-implement/);
  assert.match(impl, /subagent_type: cc-sdd-debug/);
  // レビューは子ではなく、Codex（反対側）への委任。Codex の review の行のモデルが入る
  assert.doesNotMatch(impl, /subagent_type: cc-sdd-review/);
  assert.match(impl, /node \.cc-sdd-bootstrap\/delegate\.mjs --to codex --model gpt-6\.2-sol --effort medium --instructions <file>/);
  assert.match(impl, /perform the review yourself/);
  assert.doesNotMatch(impl, /\{(implement|review|debug|delegate)\}/);
  assert.match(files.get('.claude/skills/kiro-spec-batch/SKILL.md').toString(), /cc-sdd-author/);
  // 最終検証は、読み取りだけの観点を Codex へ並列で任せる
  const validate = files.get('.claude/skills/kiro-validate-impl/SKILL.md').toString();
  assert.match(validate, /in parallel/);
  assert.match(validate, /--to codex --model gpt-6\.2-sol/);
  assert.match(validate, /subagent_type: cc-sdd-review/);
});

test('Codex の書き換え: 下線の定義名が入り、spec-reviewer の固定指定は消える', () => {
  const files = fixture('codex');
  applyPatches(files, 'codex', patches.codex);
  const batch = files.get('.agents/skills/kiro-spec-batch/SKILL.md').toString();
  // Codex が指揮のときは Claude（sonnet / medium）に任せる
  assert.match(batch, /--to claude --model sonnet --effort medium/);
  assert.doesNotMatch(batch, /gpt-5\.4|spec-reviewer|\{delegate\}/);
  assert.match(files.get('.agents/skills/kiro-impl/SKILL.md').toString(), /--to claude --model sonnet/);
});

test('目印が見つからなければ PatchError で止まる', () => {
  const files = fixture('claude', { skip: 0 });
  // 0 番目を含む kiro-impl のファイルを作らない → 対象ファイルなし
  assert.throws(() => applyPatches(files, 'claude', patches.claude), PatchError);
});

test('目印が 0 回の場合は PatchError', () => {
  const files = fixture('claude');
  files.set('.claude/skills/kiro-spec-design/SKILL.md', Buffer.from('何もない'));
  assert.throws(() => applyPatches(files, 'claude', patches.claude), /0 回見つかりました/);
});

test('目印が 2 回見つかった場合も PatchError', () => {
  const files = fixture('claude', { dupe: true });
  assert.throws(() => applyPatches(files, 'claude', patches.claude), /2 回見つかりました/);
});

test('子の定義: Claude は frontmatter にモデルと思考量、道具の制限が入る', () => {
  const md = renderClaudeAgent('review', DEFAULT_MODELS.claude.review);
  assert.match(md, /^---\nname: cc-sdd-review\n/);
  assert.match(md, /\nmodel: sonnet\neffort: medium\ntools: Read, Grep, Glob, Bash\n---\n/);
  const impl = renderClaudeAgent('implement', DEFAULT_MODELS.claude.implement);
  assert.doesNotMatch(impl, /\ntools:/); // 制限なし
});

test('子の定義: Codex は name・model・model_reasoning_effort を持つ TOML', () => {
  const toml = renderCodexAgent('review', DEFAULT_MODELS.codex.review);
  assert.match(toml, /^name = "cc_sdd_review"\n/);
  assert.match(toml, /\nmodel = "gpt-6\.2-sol"\nmodel_reasoning_effort = "medium"\n/);
  assert.match(toml, /developer_instructions = """\n[\s\S]+\n"""\n$/);
});

test('addAgents: 5 役割ぶんの定義が追加される', () => {
  const files = new Map();
  addAgents(files, 'claude', DEFAULT_MODELS.claude);
  addAgents(files, 'codex', DEFAULT_MODELS.codex);
  for (const role of ROLE_NAMES) {
    assert.ok(files.has(`.claude/agents/cc-sdd-${role}.md`));
    assert.ok(files.has(`.codex/agents/cc_sdd_${role}.toml`));
  }
});

test('委任のコマンドは設定で上書きしたモデルを使う', () => {
  const models = structuredClone(DEFAULT_MODELS);
  models.codex.review = { model: 'gpt-6.2-astra', effort: 'high' };
  const files = fixture('claude');
  applyPatches(files, 'claude', patches.claude, models);
  assert.match(files.get('.claude/skills/kiro-impl/SKILL.md').toString(), /--to codex --model gpt-6\.2-astra --effort high/);
});

test('各スキルの冒頭に指揮役の段落が入り、Codex は見出しの違うスキルにも入る', () => {
  const claude = fixture('claude');
  applyPatches(claude, 'claude', patches.claude);
  const req = claude.get('.claude/skills/kiro-spec-requirements/SKILL.md').toString();
  assert.match(req, /\*\*Conductor \(required\)\*\*: You only conduct this skill/);
  assert.match(req, /subagent_type: cc-sdd-author/);
  const codex = fixture('codex');
  applyPatches(codex, 'codex', patches.codex);
  assert.match(codex.get('.agents/skills/kiro-discovery/SKILL.md').toString(), /`cc_sdd_investigate` custom agent/);
  // 設計の検証はレビューなので、別の提供元へ任せる
  assert.match(codex.get('.agents/skills/kiro-validate-design/SKILL.md').toString(), /--to claude --model sonnet/);
});

test('Codex の権限設定: 通信は許し、書き込みは作業ツリーに限る', () => {
  const files = new Map();
  addCodexConfig(files);
  const text = files.get('.codex/config.toml').toString();
  assert.match(text, /^sandbox_mode = "workspace-write"$/m);
  assert.match(text, /^\[sandbox_workspace_write\]\nnetwork_access = true$/m);
  assert.doesNotMatch(text, /danger-full-access|writable_roots/);
});

test('すべての子の定義に、作業場所の決まりが入る', () => {
  for (const role of ROLE_NAMES) {
    assert.ok(renderClaudeAgent(role, DEFAULT_MODELS.claude[role]).includes(WORK_RULE));
    assert.ok(renderCodexAgent(role, DEFAULT_MODELS.codex[role]).includes(WORK_RULE));
  }
});
