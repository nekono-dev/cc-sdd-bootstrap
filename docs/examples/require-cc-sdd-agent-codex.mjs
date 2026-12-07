#!/usr/bin/env node
// 子の起動（spawn_agent）で、cc-sdd-bootstrap の役割別の定義（cc_sdd_*）以外を拒否する。
// Codex の PreToolUse フックから呼ぶ。入力は標準入力の JSON。終了コード 2 でその呼び出しを止める。
// Codex では、ツール名が "collaborationspawn_agent"、子の種類が tool_input.agent_type に入る（実機で確認）。
import { readFileSync } from 'node:fs';

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0); // 読めない入力は通す（フックの不具合で作業を止めない）
}
if (!/spawn_agent/.test(String(input.tool_name ?? ''))) process.exit(0); // 子の起動以外は対象外
const type = input.tool_input?.agent_type ?? '';
if (!/^cc_sdd_(implement|investigate|review|debug|author)$/.test(type)) {
  process.stderr.write(
    `子は cc-sdd-bootstrap の役割別の定義で起動してください（agent_type: cc_sdd_implement / investigate / review / debug / author）。指定された値: ${JSON.stringify(type)}\n`,
  );
  process.exit(2);
}
