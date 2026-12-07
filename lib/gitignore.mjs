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
  // 別の提供元へレビューを任せる実行ファイル（導入のたびに作り直す）
  lines.push('/.kiro/settings/', '/.cc-sdd-bootstrap/');
  return lines;
}

// 追記後の本文と、追加した行を返す（書き込みはしない）。
export function mergeLines(current, wanted) {
  const present = new Set(current.split(/\r?\n/).map((l) => l.trim()));
  const missing = wanted.filter((l) => !present.has(l));
  if (missing.length === 0) return { text: current, added: [] };
  const prefix = current === '' || current.endsWith('\n') ? current : `${current}\n`;
  return { text: `${prefix}${missing.join('\n')}\n`, added: missing };
}

export async function appendExcludes(dir, agents) {
  const file = path.join(dir, '.gitignore');
  let current = '';
  try {
    current = await readFile(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const { text, added } = mergeLines(current, excludeLines(agents));
  if (added.length > 0) await writeFile(file, text);
  return added;
}
