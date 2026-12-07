// 配置: vendor ごとの生成物を 1 つにまとめ、対象ディレクトリへ書き出す。
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class PlaceError extends Error {}

// vendor ごとの Map を 1 つにまとめる。同じパスで内容が違えば PlaceError
//（.kiro/settings などの共有パスは両 vendor で同一のはず）。
export function mergeFiles(perVendor) {
  const merged = new Map();
  for (const [vendor, files] of Object.entries(perVendor)) {
    for (const [rel, buf] of files) {
      const prev = merged.get(rel);
      if (prev && !prev.buf.equals(buf)) {
        throw new PlaceError(`${rel} の内容が ${prev.vendor} 用と ${vendor} 用で食い違っています。cc-sdd の出力が想定と異なります。`);
      }
      if (!prev) merged.set(rel, { vendor, buf });
    }
  }
  return new Map([...merged].map(([rel, { buf }]) => [rel, buf]));
}

// 相対パスが対象ディレクトリの外へ出ないことを確かめて、全ファイルを書き出す。
export async function placeFiles(dir, files) {
  const root = path.resolve(dir);
  for (const [rel, buf] of files) {
    const dest = path.resolve(root, rel);
    if (dest !== root && !dest.startsWith(root + path.sep)) throw new PlaceError(`配置先が対象ディレクトリの外です: ${rel}`);
  }
  for (const [rel, buf] of files) {
    const dest = path.join(root, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buf);
  }
}
