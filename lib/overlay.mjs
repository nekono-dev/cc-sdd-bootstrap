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
// すべての子に共通の作業場所の決まり。子は親より広い範囲へ書き出しがちなので、定義の中で縛る。
export const WORK_RULE =
  'Do all work inside the project directory. Put temporary working files (drafts, verification scripts, etc.) in ' +
  '.cc-sdd-bootstrap/tmp/ and never write to /tmp or anywhere outside the project.';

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
  lines.push('---', '', `${def.instructions}${WORK_RULE}`, '');
  return lines.join('\n');
}

// Codex の子の定義（TOML）。識別はファイル名でなく name フィールド。
export function renderCodexAgent(role, { model, effort }) {
  const def = ROLES[role];
  if (`${def.instructions}${WORK_RULE}`.includes('"""')) throw new PatchError(`${role} の指示文に """ を含められません。`);
  return [
    `name = ${JSON.stringify(agentName('codex', role))}`,
    `description = ${JSON.stringify(def.description)}`,
    `model = ${JSON.stringify(model)}`,
    `model_reasoning_effort = ${JSON.stringify(effort)}`,
    'developer_instructions = """',
    `${def.instructions}${WORK_RULE}`,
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

// Codex のサンドボックスの権限設定（プロジェクト設定）。導入のたびに、この内容で上書きする。
// 通信を許すのは、Codex が指揮役のとき、レビューを任せる先（claude -p）がモデルへ接続するため。
// ファイルへの書き込みは、作業ツリーの中に限ったままにする（workspace-write）。
export const CODEX_CONFIG_PATH = '.codex/config.toml';
export const CODEX_CONFIG = [
  '# cc-sdd-bootstrap が書く設定。導入のたびにこの内容で上書きされる（手編集は消える）。',
  '# 通信を許す理由: レビューを別の提供元（claude -p）へ任せるため。書き込みは作業ツリーの中に限る。',
  'sandbox_mode = "workspace-write"',
  '',
  '[sandbox_workspace_write]',
  'network_access = true',
  '',
].join('\n');

export function addCodexConfig(files) {
  files.set(CODEX_CONFIG_PATH, Buffer.from(CODEX_CONFIG, 'utf8'));
}
