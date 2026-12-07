// 実行中の本ツール自身の版（git のコミット）を調べる。導入先に「固定する版」として書くため。
// npx（github:）で実行されたときは、node_modules/.package-lock.json の resolved の末尾（#コミット）に入っている。
// 手元のリポジトリから直接実行したときは、そのリポジトリの HEAD。どちらでもなければ null。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_SOURCE = 'github:nekono-dev/cc-sdd-bootstrap';

export function currentRef(packageRoot) {
  try {
    const lock = JSON.parse(readFileSync(path.join(packageRoot, '..', '.package-lock.json'), 'utf8'));
    const resolved = lock.packages?.['node_modules/cc-sdd-bootstrap']?.resolved ?? '';
    const m = /#([0-9a-f]{40})$/.exec(resolved);
    if (m) return m[1];
  } catch {
    // 次の方法へ
  }
  if (existsSync(path.join(packageRoot, '.git'))) {
    try {
      return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: packageRoot, encoding: 'utf8' }).trim();
    } catch {
      // 分からない
    }
  }
  return null;
}
