# Brief: delegate-enforcement

## Problem
調査・レビュー・デバッグは「別の提供元を先に使う」（`delegate.mjs`）と区画で定めているが、BRW での長い実行（2026-12-01、Claude Code）で守られなかった。`Agent` ツールの起動・再開が約 20 回あったのに、`delegate.mjs` の実行は 0 回。規則は最初から文脈にあった。気づいたのは利用者の質問で、仕組みの側に知らせるものが無かった。引き継ぎ: `.kiro/discovery-notes/subagent-delegation-enforcement-discovery.md`。

## Current State
- 区画（`agent-section-claude.md`）は、先に「Launch (Claude): `Agent` ツールで `cc-sdd-*-haiku` を使う」という箇条を置き、「別の提供元を先に」を次の段落に置く。箇条を先に読むと `Agent` ツールの使い方の説明として完結して見える。
- 実行時に近い手順書（`kiro-impl` の `SKILL.md`）は `Agent` ツールとしか書かず、`delegate.mjs` に触れない。手順書は上流（cc-sdd）が導入のたびに上書きするため、直しても持続しない。
- 強制する仕組みが無い。slim-phase2 で撤去した `subagent-check` は子のモデルの検査だけで、別の提供元を先に使うことは当初から文面だけの規則だった（履歴で確認した範囲）。`kiro-gate` の PreToolUse は手順書の先読みにしか使わない。
- `delegate.mjs` は終了時に何も記録しない。呼び出し側のセッション ID も知らない。

## Desired Outcome
- Claude Code で調査・レビュー・デバッグの静的な定義（`cc-sdd-investigate-*`・`cc-sdd-review-*`・`cc-sdd-debug-*`）を `Agent` ツールで起動しようとすると、同じ役割の `delegate.mjs` を先に実行していなければ、フックが拒否し、実行する 1 件のコマンドを示す。
- `delegate.mjs` が終了コード 0 以外（入口が止まった 2、子の CLI の失敗の 1 など）で終わった役割は、30 分以内なら静的な定義を起動できる（利用者の判断: 0 以外はすべて戻れる）。終了コード 0（成功）の後は、同じ役割の静的な定義を拒否し、再レビューのたびに `delegate.mjs` の新しい実行を求める。
- `cc-sdd-implement-haiku` の起動には影響しない。判定できないとき（記録の破損・入力の欠け）は通す（steering の「手順書の強制」と同じ向き）。
- 区画は、実装と、調査・レビュー・デバッグで箇条を分け、後者は「先に `delegate.mjs`、使えないときだけ静的な定義」と順序を明示する。

## Approach
- 新しい関門 `delegate-gate.mjs`（入口）＋ `delegate-gate-rules.mjs`（純粋な判定）。`.claude/settings.json` の PreToolUse に 1 件登録し、`lib/catalog.mjs`・`package.json` の `files` に載せる。既存の `kiro-gate` には混ぜない（関門ごとに配置物を分ける方針。状態の単位も、セッションごとの kiro-gate と、リポジトリごとの記録で違う）。
- 記録: `delegate.mjs` が終了時に、役割・時刻・終了コードを、一時ディレクトリ配下（`kiro-gate` の状態ファイルと同じ流儀。リポジトリの頂点のハッシュで引く）の小さな JSON に書く。セッション ID は使わない（`delegate.mjs` が知らないため）。書き込みの失敗は委任の結果に影響させない。
- 対象のツール名・入力: Claude Code は `Agent`、入力の `subagent_type`（subagent-delegation の PoC で確認済みの前提。版を上げたときは確かめ直す）。
- 拒否の文面は、1 行目に結論、2 行目に実行する 1 件（`node .agent-hooks/cc-sdd-bootstrap/delegate.mjs --from claude --role <役割> --instructions <ファイル>`）。
- Codex が指揮役のときは対象外。Codex には調査・レビュー・デバッグの静的な定義が無く、指揮役自身が戻り先のため、抜け道が無い。
- 手間の削減（指示ファイルの雛形）は今回は入れない。

## Scope
- **In**: `delegate-gate`（入口・判定・登録・配置物の一覧への追加・テスト）、`delegate.mjs` の記録の書き込み、区画の箇条の整理（Claude 用。Codex 用は役割の分担が変わらなければ触らない）、steering（tech.md の関門の一覧）への反映、`Agent` ツールの `subagent_type` を受け取れることと拒否が効くことの PoC 文書。
- **Out**: `cc-sdd-review-sonnet` などの `tools` が `Read, Grep, Glob` だけで手順書の `git diff` を実行できない食い違い（別件。この対応の後に、読み取り専用の `git` だけを許せるかを確かめる）、指示ファイルの雛形、実装の委任（`--role implement` は委任しない方針のまま）、Codex 指揮役の側の強制、子のモデルの検査の復活。

## Boundary Candidates
- 判定の部品（役割・記録・時刻から許可か拒否かを返す純粋な関数）
- 記録の書き込み（`delegate.mjs` の終了時）
- 登録と配置（`settings.json`・`catalog`・`package.json`）
- 区画の文面

## Out of Boundary
- cc-sdd 本体の手順書の書き換え、BRW 固有の知識、モデル名の決め方。

## Upstream / Downstream
- **Upstream**: subagent-delegation（`delegate.mjs`・静的な定義）、slim-phase2、kiro-gate の型（入口＋rules）、**slim-phase3**（区画の目印の全廃が先。同じ `agent-section-*.md` を書き換えるため）。
- **Downstream**: 導入先すべて（`update` で関門と区画が配られる）。

## Existing Spec Touchpoints
- **Extends**: subagent-delegation（`delegate.mjs` の終了時の記録）。
- **Adjacent**: kiro-gate（同じ PreToolUse に並ぶ別の関門。互いの判定に影響しない）、slim-phase3（区画のファイル）。

## Constraints
- Node.js 22 以上、外部パッケージなし。コメントと出力は日本語。数十行の追加にとどめ、設定項目は足さない。
- Claude Code の動作に依存する前提は、設計の承認前に PoC で確かめ、PoC 文書に残す。
