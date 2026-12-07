// .gitignore への追記。まだ書かれていない行だけを末尾に足す（目印のブロックは作らない）。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// 導入物の除外行。.kiro/steering と .kiro/specs（利用中に作る仕様書）は除外しない。
export function excludeLines(agents) {
  const lines = [];
  if (agents.includes('claude')) {
    lines.push('/.claude/skills/kiro-*/', '/.claude/agents/cc-sdd-*.md', '/CLAUDE.md');
  }
  if (agents.includes('codex')) {
    lines.push('/.agents/skills/kiro-*/', '/.codex/agents/cc_sdd_*.toml', '/.codex/config.toml', '/AGENTS.md');
  }
  // .cc-sdd-bootstrap/ は、設定とインストーラだけをコミット対象にし、残り（delegate.mjs・tmp/・導入済みの印）は除外する
  lines.push('/.kiro/settings/', '/.cc-sdd-bootstrap/*', '!/.cc-sdd-bootstrap/settings.json', '!/.cc-sdd-bootstrap/install.mjs', '!/.cc-sdd-bootstrap/require-cc-sdd-agent.mjs');
  return lines;
}

// 以前の版が書いた行。ディレクトリごとの除外は、中の一部だけを除外から外せないため、あれば消す。
const LEGACY_LINES = ['/.cc-sdd-bootstrap/'];

// 追記後の本文と、追加した行を返す（書き込みはしない）。
export function mergeLines(current, wanted) {
  const kept = current.split('\n').filter((l) => !LEGACY_LINES.includes(l.trim()));
  const removedLegacy = kept.length !== current.split('\n').length;
  if (removedLegacy) current = kept.join('\n');
  const present = new Set(current.split(/\r?\n/).map((l) => l.trim()));
  const missing = wanted.filter((l) => !present.has(l));
  if (missing.length === 0) return { text: current, added: [], changed: removedLegacy };
  const prefix = current === '' || current.endsWith('\n') ? current : `${current}\n`;
  return { text: `${prefix}${missing.join('\n')}\n`, added: missing, changed: true };
}

export async function appendExcludes(dir, agents) {
  const file = path.join(dir, '.gitignore');
  let current = '';
  try {
    current = await readFile(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const { text, added, changed } = mergeLines(current, excludeLines(agents));
  if (changed) await writeFile(file, text);
  return added;
}
