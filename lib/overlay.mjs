// 差分の重ね合わせ: SKILL.md の書き換え、子の定義の追加、不要になった上流ファイルの除去。
// 対象は collectFiles が返す Map（相対パス → Buffer）。ディスクには触れない。
import { agentName, DEFAULT_MODELS, ROLE_NAMES, ROLES } from './roles.mjs';

export class PatchError extends Error {}

const SKILL_ROOT = { claude: '.claude/skills', codex: '.agents/skills' };

// 別の提供元へレビューを任せる実行コマンドの置き場所（導入先）
export const DELEGATE_PATH = '.cc-sdd-bootstrap/delegate.mjs';

// 指揮役の反対側の提供元
const OTHER = { claude: 'codex', codex: 'claude' };

// {delegate} の置き換え先。指揮役 vendor の反対側の、review 役のモデルと思考量を使う。
export function delegateCommand(vendor, models) {
  const to = OTHER[vendor];
  const { model, effort } = models[to].review;
  return `node ${DELEGATE_PATH} --to ${to} --model ${model} --effort ${effort} --instructions <file>`;
}

// text 内の {implement} などを、その vendor の子の定義名に、{delegate} を委任のコマンドに置き換える。
function expand(text, vendor, models) {
  return text
    .replace(/\{delegate\}/g, () => delegateCommand(vendor, models))
    .replace(/\{(implement|investigate|review|debug|author)\}/g, (_, role) => agentName(vendor, role));
}

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

// patches は patches/skills.json の vendor 分の配列。1 件でも期待回数と違えば PatchError。
export function applyPatches(files, vendor, patches, models = DEFAULT_MODELS) {
  for (const patch of patches) {
    const file = `${SKILL_ROOT[vendor]}/${patch.skill}/SKILL.md`;
    const buf = files.get(file);
    if (!buf) throw new PatchError(`書き換え対象 ${file} が cc-sdd の生成物にありません。`);
    const original = buf.toString('utf8');
    const expected = patch.expect ?? 1;
    const found = countOccurrences(original, patch.find);
    if (found !== expected) {
      const head = patch.find.length > 70 ? `${patch.find.slice(0, 70)}…` : patch.find;
      throw new PatchError(
        `${file} で目印が ${expected} 回であるべきところ ${found} 回見つかりました: ${JSON.stringify(head)}\n` +
          'cc-sdd の版が変わった可能性があります。patches/skills.json の目印を見直してください。',
      );
    }
    const text = expand(patch.text, vendor, models);
    let updated;
    if (patch.where === 'before') updated = original.replace(patch.find, () => text + patch.find);
    else if (patch.where === 'after') updated = original.replace(patch.find, () => patch.find + text);
    else if (patch.where === 'replace') updated = original.replace(patch.find, () => text);
    else throw new PatchError(`未知の where です: ${patch.where}`);
    files.set(file, Buffer.from(updated, 'utf8'));
  }
}

// Claude の子の定義（Markdown + YAML frontmatter）
export function renderClaudeAgent(role, { model, effort }) {
  const def = ROLES[role];
  const lines = [
    '---',
    `name: ${agentName('claude', role)}`,
    `description: ${JSON.stringify(def.description)}`,
    `model: ${model}`,
    `effort: ${effort}`,
  ];
  if (def.tools) lines.push(`tools: ${def.tools.join(', ')}`);
  lines.push('---', '', def.instructions, '');
  return lines.join('\n');
}

// Codex の子の定義（TOML）。識別はファイル名でなく name フィールド。
export function renderCodexAgent(role, { model, effort }) {
  const def = ROLES[role];
  if (def.instructions.includes('"""')) throw new PatchError(`${role} の指示文に """ を含められません。`);
  return [
    `name = ${JSON.stringify(agentName('codex', role))}`,
    `description = ${JSON.stringify(def.description)}`,
    `model = ${JSON.stringify(model)}`,
    `model_reasoning_effort = ${JSON.stringify(effort)}`,
    'developer_instructions = """',
    def.instructions,
    '"""',
    '',
  ].join('\n');
}

// 子の定義を files に追加する。
export function addAgents(files, vendor, models) {
  for (const role of ROLE_NAMES) {
    if (vendor === 'claude') {
      files.set(`.claude/agents/${agentName('claude', role)}.md`, Buffer.from(renderClaudeAgent(role, models[role]), 'utf8'));
    } else {
      files.set(`.codex/agents/${agentName('codex', role)}.toml`, Buffer.from(renderCodexAgent(role, models[role]), 'utf8'));
    }
  }
}

// 上流の spec-reviewer.toml（gpt-5.4 固定）は使わない。書き換えた SKILL.md は cc_sdd_review を指す。
export function dropUpstreamCodexAgent(files) {
  files.delete('.codex/agents/spec-reviewer.toml');
}

// 別の提供元へレビューを任せる実行ファイルを files に追加する（source はその内容）。
export function addDelegate(files, source) {
  files.set(DELEGATE_PATH, Buffer.from(source, 'utf8'));
}

// 指揮役の決まり。標準文書（CLAUDE.md / AGENTS.md）の末尾に書き足す。
// この文書は導入のたびに cc-sdd が作り直すので、書き足しは毎回同じ結果になる（目印は要らない）。
const CONDUCTOR_DOC = { claude: 'CLAUDE.md', codex: 'AGENTS.md' };

export function conductorRule(vendor, models = DEFAULT_MODELS) {
  const child = (role) => (vendor === 'claude' ? `\`subagent_type: ${agentName('claude', role)}\`` : `the \`${agentName('codex', role)}\` custom agent`);
  return [
    '',
    '## Conductor rule (cc-sdd-bootstrap)',
    '',
    'You are the conductor. Do not do the work yourself; hand every piece of work to a child agent, and keep your own context small.',
    '',
    `- Implementation and fixes: ${child('implement')}`,
    `- Investigation (reading code, researching): ${child('investigate')}`,
    `- Root-cause debugging: ${child('debug')}`,
    `- Writing specs (requirements, design, tasks): ${child('author')}`,
    `- Review: the other provider, with \`${delegateCommand(vendor, models)}\` (the exact command is also written in the skills that need it). If it exits non-zero, review it yourself and tell the user in one line.`,
    '',
    'Your own work is limited to: talking with the user and asking questions, choosing the next step, giving each child its scope and the paths it needs (not whole files), reading children\'s reports, updating state files (tasks.md, spec.json), committing, and getting approvals. When a kiro-* skill tells you to do its main work inline, give the skill path and the target to the matching child instead, and use the child\'s report.',
    '',
  ].join('\n');
}

// 標準文書の末尾に指揮役の決まりを書き足す。標準文書が無ければ失敗（cc-sdd の出力が想定と異なる）。
export function addConductorRule(files, vendor, models = DEFAULT_MODELS) {
  const doc = CONDUCTOR_DOC[vendor];
  const buf = files.get(doc);
  if (!buf) throw new PatchError(`${doc} が cc-sdd の生成物にありません。`);
  const body = buf.toString('utf8');
  files.set(doc, Buffer.from(`${body.endsWith('\n') ? body : `${body}\n`}${conductorRule(vendor, models)}`, 'utf8'));
}
