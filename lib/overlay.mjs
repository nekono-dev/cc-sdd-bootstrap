// 差分の重ね合わせ: SKILL.md の書き換え、子の定義の追加、不要になった上流ファイルの除去。
// 対象は collectFiles が返す Map（相対パス → Buffer）。ディスクには触れない。
import { agentName, ROLE_NAMES, ROLES } from './roles.mjs';

export class PatchError extends Error {}

const SKILL_ROOT = { claude: '.claude/skills', codex: '.agents/skills' };

// text 内の {implement} などを、その vendor の子の定義名に置き換える。
function expand(text, vendor) {
  return text.replace(/\{(implement|investigate|review|debug|author)\}/g, (_, role) => agentName(vendor, role));
}

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

// patches は patches/skills.json の vendor 分の配列。1 件でも期待回数と違えば PatchError。
export function applyPatches(files, vendor, patches) {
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
    const text = expand(patch.text, vendor);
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
