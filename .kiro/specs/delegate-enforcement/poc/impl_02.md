# PoC impl_02: 起動済みの担当への再開（SendMessage）の取り締まりが実機の Claude Code で効くこと

- 対象: 担当の識別子の記録（`PostToolUse`）と、再開の拒否・許可（`PreToolUse` の `SendMessage`）が、実際の `claude -p` で動くこと（要件 8.1〜8.3）。
- 段階: impl

## 実施内容
- 実施日: 2026-12-01
- 環境と版: Claude Code 2.1.329（Linux）。指揮役は `haiku`、子は `cc-sdd-review-sonnet`。使い捨ての `git init` だけのディレクトリに、配置物 `delegate-gate.mjs`・`delegate-gate-rules.mjs`、定義 1 件、`.claude/settings.json`（`PreToolUse` の `Agent|Task|SendMessage` と `PostToolUse` の `Agent|Task`）を置いた。記録の置き場は `TMPDIR` で分離した。許可するツールは `Agent,ToolSearch,SendMessage` に限った。
- シナリオ 1: レビューの失敗の記録（終了コード 7・直近）を置き、子を起動 → `SendMessage` で `agentId` 宛てに再開した。
- シナリオ 2: 委任の記録を成功（終了コード 0）に書き換え、新しい指揮役から同じ `agentId` 宛てに再開した。

## 結果
- シナリオ 1: 起動は許可され、`PostToolUse` で `agentId` と役割 `review` が記録された。再開も許可され、子は 2 回目の質問にも答えた（要件 8.1・8.3）。
- シナリオ 2: 再開は拒否され、指揮役に次の文面が届いた（要件 8.2）。末尾 2 行は、`--role review` のコマンドと「委任が使えない（終了コードが 0 以外）ときだけ、この担当を再開できます。」。指揮役は再開せずに利用者へ判断を求めた。
- 実機の入力の形は impl_01 のとおり（`tool_response.agentId`・`SendMessage` の `to`）。

## 確かめられなかったこと
- `run_in_background: true` で起動した子の `tool_response` の形。
- 名前（`name`）つきの宛先（この版の `Agent` に項目が無い）。
