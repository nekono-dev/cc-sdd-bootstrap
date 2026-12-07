#!/usr/bin/env node
// 子の起動（Agent ツール）で、cc-sdd-bootstrap の役割別の定義（cc-sdd-*）以外を拒否する。
// Claude Code の PreToolUse フックから呼ぶ。入力は標準入力の JSON。終了コード 2 でその呼び出しを止める。
import { readFileSync } from 'node:fs';

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0); // 読めない入力は通す（フックの不具合で作業を止めない）
}
const type = input.tool_input?.subagent_type ?? '';
if (!/^cc-sdd-(implement|investigate|review|debug|author)$/.test(type)) {
  process.stderr.write(
    `子は cc-sdd-bootstrap の役割別の定義で起動してください（subagent_type: cc-sdd-implement / investigate / review / debug / author）。指定された値: ${JSON.stringify(type)}\n`,
  );
  process.exit(2);
}
