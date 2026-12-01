# Brief: slim-phase3

## Problem
cc-sdd-bootstrap の `uninstall`（取り外し）のために作られた構造が、エージェントの読む文書を増やしている恐れがある（利用者の指摘、2026-11-30）。特に CLAUDE.md・AGENTS.md の運用の区画は、取り外しの範囲を示す目印の行（`<!-- cc-sdd-bootstrap:begin/end -->`）と、「編集しない」案内文 2 行を持つ。これらは実作業に要らない文である。

## Current State
- `lib/cli.mjs`・`lib/plan.mjs`・`lib/target.mjs` に `uninstall` の操作（取り外しの計画・Codex の承認記録の取り除き・フック登録の除去）がある。`lib/blocks.mjs` の `removeBlock`、`lib/hooks-merge.mjs` の `removeHooks` は取り外し専用。
- 区画の目印は、取り外しのほかに「区画が入っているか」「中身が古いか」の判定と、区画だけの書き直し（`install-rules.mjs` の `inspectSection`・`replaceSection`・`validateSectionText`、`install-cc-sdd.mjs`）にも使われている。
- 区画の文章（`.agent-hooks/cc-sdd-bootstrap/agent-section-{claude,codex}.md`、各 25 行）の先頭に、目印の行と「編集しない」案内が 2 文ある。
- `.gitignore` にも目印（`# >>> / <<< cc-sdd-bootstrap`）があるが、これは利用者のファイルを読む人向けで、エージェントの文脈に入らない。
- BRW（branch-release-workflow）は 2026-11-30 に 1.5.0（プラグインと Codex 用の clone。同じコミット `9225b9f`）へ更新済み。worktree の置き場は `.claude/worktrees/` から `.worktree/` に変わり、宣言の `autoApprove`（省略が有効）と `preview`（読み捨て）は不要になった。宣言ファイルと `.gitignore`、steering の記述はこの対応で更新済み。
- `.cc-sdd-bootstrap.json` の `workflow`・`subagents` は slim-phase2 で廃止済み（作業ツリーに未コミットの削除差分がある。コミットに含める）。

## Desired Outcome
- `uninstall` の操作と、取り外し専用のコード・テスト・README の記述・steering の記述が無くなる。
- CLAUDE.md・AGENTS.md の区画から、目印の行と「編集しない」案内が無くなり、区画は運用の案内だけになる（利用者の判断: 目印を全廃し、判定を文面で行う）。
  - 区画が入っているかは、区画の先頭の固有の 1 文で判定する。
  - 中身が古いときは、区画だけの書き直しをやめ、cc-sdd を入れ直して標準の文書ごと作り直す（両ファイルはコミットしない生成物なので安全）。区画専用の処理（`replaceSection`・`validateSectionText`・区画の書き直しの失敗の分岐）は消える。
- `.gitignore` の目印と、フックの登録の印（`/.agent-hooks/cc-sdd-bootstrap/` を含むコマンド）は、`init`・`update` の置き換えに要るので残す。
- 残る設定値を、BRW 最新版との重複という観点で確かめる（現時点の見立て: `codex.trustHooks` は BRW のフックの承認とは別物で残る）。`OBSOLETE_CONFIG_KEYS`（`workflow`・`subagents`）の案内は、設定ファイルに古いキーが残る導入先がありうる間は残すか、利用者の判断で外す。

## Approach
- 1 つの新しい spec `slim-phase3` で、`uninstall` の撤去と区画の目印の全廃を行う。
- 区画の文章を変える作業なので、導入済みの区画が古い（目印あり）導入先でも、`update` と導入のフックで新しい形へ移れることを要件に含める。
- 検証できる前提（Claude Code・Codex が区画の目印なしで同じ指示を読むこと）は、区画の文面の変更だけで済むので追加の PoC は要らない見立て。設計で確かめる。

## Scope
- **In**: `uninstall` の操作・計画・取り外し専用の関数・テスト・README・steering（tech.md の「uninstall は…」の判断）の撤去。区画の目印と案内文の全廃と、判定・書き直しの文面ベースへの置き換え。古い区画（目印あり）から新しい形への移行。`.cc-sdd-bootstrap.json` の未コミットの削除差分の取り込み。
- **Out**: BRW 自体の改変、フックの登録の印と `.gitignore` の目印の撤去、cc-sdd 本体の改変、kiro-gate・install-freshness・codex-trust の挙動変更。

## Boundary Candidates
- コマンドの面（`cli`・`plan`・`target` の `uninstall` 分岐）
- 区画の面（`blocks`・`install-rules`・`install-cc-sdd`・区画の文章）
- 文書・設定の面（README・steering・`config-schema` の旧キー案内）

## Out of Boundary
- 取り外しの代替機能（利用者が git と手作業で外す）

## Upstream / Downstream
- **Upstream**: installer-core（`init`・`update`・`uninstall`・区画の目印）、session-install（区画の判定と書き直し）、slim-phase1・slim-phase2（区画の最小化・設定の廃止）。
- **Downstream**: このリポジトリ自身と skyshare の更新（`update` で新しい形の区画へ移る）。

## Existing Spec Touchpoints
- **Extends**: installer-core、session-install（要件・設計の該当箇所を改訂するか、この spec に引き継ぐかは要件の段階で決める。slim-phase2 と同じ扱い）。
- **Adjacent**: codex-hook-trust（`uninstall` 時の承認記録の取り除きを撤去する。承認の書き込み自体は残す）、install-freshness（区画の鮮度の見方に影響しないことを確認する）。

## Constraints
- Node.js 22 以上、外部パッケージなし。コメントと出力は日本語。
- このリポジトリは `develop` を作業ブランチとして使う（宣言どおり）。実装は `brw create` の `dev/*` の worktree（置き場は `.worktree/`）で行う。
