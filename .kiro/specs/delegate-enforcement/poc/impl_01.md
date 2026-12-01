# PoC impl_01: 委任の関門が実機の Claude Code で効くことと、再開（SendMessage）の入力の形

- 対象: 委任の関門が、実際の `claude -p` で静的な定義の起動を拒否して理由が指揮役に届くこと（要件 1.1・1.2・1.3）と、フックが受け取る `tool_name`・`tool_input`・`tool_response` の実際の名前と形（design.md の「Revalidation Triggers」、tech.md の PoC の決まり）。あわせて、再開（`SendMessage`）の取り締まりの可否（research.md のギャップ分析 5 の選択肢 B）を調べるための入力の記録。
- 段階: impl

## 実施内容
- 実施日: 2026-12-01
- 環境と版: Claude Code 2.1.329（Linux）。モデルは指揮役 `haiku`、子は `cc-sdd-review-sonnet`（`sonnet`）。使い捨ての導入先（`git init` しただけのディレクトリ）に、配置物 `delegate-gate.mjs`・`delegate-gate-rules.mjs`、`cc-sdd-review-sonnet` の定義、`.claude/settings.json`（関門を `PreToolUse`・matcher `Agent|Task` で登録、入力をそのまま記録するだけの確認用フックを `PreToolUse`・`PostToolUse` に登録）を置いた。記録の置き場は `TMPDIR` を一時ディレクトリにして分離した。スクリプトと入力・出力はリポジトリの外の一時ディレクトリに置き、リポジトリには残していない。
- シナリオ 1（記録なし）: `claude -p` に「Agent ツールで `cc-sdd-review-sonnet` を 1 回起動する」よう指示した。
- シナリオ 2（失敗の記録あり）: `review` の失敗の記録（終了コード 7・直近）を判定部品で書いてから、「Agent ツールで子を起動し、`SendMessage` で再開する」よう指示した。

## 結果と仕様への反映
- シナリオ 1: 起動は拒否され、指揮役に次の 3 行がそのまま届いた（`PreToolUse:Agent hook error:` の接頭辞付き）。指揮役はこの理由を引用して、委任を先に行うよう案内し、子の起動を再試行しなかった。要件 1.1・1.2・1.3 は実機で成立した。
  1. 調査・レビュー・デバッグは先に別の提供元へ委任してください。この定義は今は起動できません。
  2. `node .agent-hooks/cc-sdd-bootstrap/delegate.mjs --from claude --role review --instructions <指示ファイル>`
  3. 委任が使えない（終了コードが 0 以外）ときだけ、この定義を起動できます。
- 入力の実際の形（`PreToolUse`）: `tool_name` は `Agent`（`Task` ではない）。`tool_input` は `description`・`prompt`・`subagent_type`（定義名）・`run_in_background`。ほかに `session_id`・`tool_use_id` などがある。設計の前提（`Agent`・`subagent_type`）のとおり。`Agent|Task` の matcher は、この版では `Agent` が効いている。
- シナリオ 2: 失敗の記録（30 分以内）があると起動は許可され、子は動いて結果を返した（要件 2.1）。
- 再開（`SendMessage`）: `SendMessage` は延期されたツールで、`ToolSearch` で読み込んだ後に使える。`PreToolUse` の入力は `tool_input.to`（宛先。子の `agentId`）・`message`・`summary` など。応答は `{"success": true, "message": "Resuming agent …", "resumedAgentId": …}`。再開は実際に動き、子は 2 回目の指示にも答えた。この関門は `Agent` の起動だけを見るので、再開は止まらない（範囲外としていた抜け道が、実機でも存在する）。
- 選択肢 B（再開の取り締まり）の可否: **技術的に可能**。`Agent` の `PostToolUse` の `tool_response` に `agentId` と `agentType`（定義名。例 `cc-sdd-review-sonnet`）が入るので、「`agentId` → 役割」を記録でき、`SendMessage` の `PreToolUse` で `tool_input.to` が記録にある `agentId` なら、同じ判定（成功の記録の後は拒否）を適用できる。`Agent` の入力に `name` の項目は無い（この版）ため、宛先は `agentId` で来る。見込みは設計の延長（フック登録 2 件・記録に `agentId` の対応を足す）。
- 仕様・設計への反映: 要件・設計に変更は要らない。tech.md の関門の記述に「起動後の再開は止められない」を残した。再開の取り締まりは、別の spec の候補（利用者の判断）として、積み残しのメモに可否の結果を追記した。

## 確かめられなかったこと
- `run_in_background: true` で起動した子の `tool_response` の形（`agentId` が同じ形で入るか）。
- 再開されたときの `agentType` の引き継ぎと、名前（`name`）つきの宛先の挙動（この版の `Agent` に `name` の項目が無いため）。
- Codex 側の同様の入力（この spec の範囲外）。
- 複数のセッションが同じリポジトリで同時に動く場合の記録の共有（設計で許容としたもので、実機では試していない）。
