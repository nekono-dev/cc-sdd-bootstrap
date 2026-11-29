# Brief: slim-phase2

## Problem
cc-sdd-bootstrap が導入する仕組みが大きく複雑になり、cc-sdd 本来の動きを冗長にしている（利用者の指摘、2026-11-29）。Phase 1（区画の最小化と feasibility 撤去、PR #19）で入力トークンの大きな消費源は止めたが、次の 2 つが残っている。
- work-branch-flow（作業ブランチの強制と検証後の PR の案内）: フックのスクリプト 2 ファイル（約 1,100 行）・テスト・設定項目が、cc-sdd の標準の動きの上に別の規則を重ねている。ブランチ運用は利用者側の仕組み（brw など）が担える。
- subagent-delegation: 役割表・動的なエージェント定義の生成・子のモデルを検査して拒否するフック・設定による上限などの仕組み（合計約 2,300 行とテスト）が大きい。目的は「cc-sdd 本来の動きに任せると子が指揮役と同じモデルになり、トークンを大きく消費する」のを防ぐことと、「外部の提供元（Codex など）を使えるときは積極的に使い、指揮役のトークンを減らす」ことだが、その実現に対して仕組みが過剰。

## Current State
- work-branch-flow: `work-branch-gate.mjs`・`work-branch-gate-rules.mjs`（入力時・ツール起動前・Stop の 3 時点でブランチと PR を判定）、設定 `workflow.branchGate`・`workflow.prAfterValidate`・`workflow.baseBranches`、専用のテスト。区画の案内は Phase 1 で既に外した。
- subagent-delegation: 設定 `subagents`（役割表の上書き・上限）から `.claude/agents/cc-sdd-*.md`（12 個）と `.codex/agents/cc_sdd_implement.toml` を動的に生成する（`subagent-roles.mjs`、約 740 行）。`subagent-check.mjs` がフックで、未指定・指揮役と同じモデルの子の起動を拒否する。`delegate.mjs` が別の提供元の CLI（`codex exec`・`claude -p`）を起動し、役割からモデル名を求める（`--resolve-model`）。区画に役割表（8 行）と起動手順がある。
- Codex のフックの承認の記録（`codex-trust`）は、子の起動だけでなく、Codex で動く他のフック（導入・kiro-gate・鮮度の検知）のためにも要るので、この見直しの対象外で残す（利用者の判断）。

## Desired Outcome
- work-branch-flow が丸ごと無くなる（フック・設定項目・テスト・spec 文書）。ブランチと PR の運用は cc-sdd-bootstrap の外に任せる。
- subagent-delegation が、次の最小の形に縮む。
  - 安い自社モデルを固定した、静的なエージェント定義（設定からの動的な生成・上限・役割表の上書きは無い）。cc-sdd が Agent ツールでそのまま使え、子が指揮役と同じ高いモデルになるのを避ける。
  - 別の提供元の CLI を起動する入口（`delegate.mjs`）。ただしモデル名を求める `--resolve-model` と、役割表に基づく動的な選択は外し、役割と提供元の対応を固定にする。
  - 区画の案内は、役割の分担を数行で述べるだけにする。
- 役割の分担: 調査・レビュー・デバッグは外部の提供元に任せる（使えるときは積極的に使う。使えないときは同じ提供元の安い定義にする）。実装は同じ提供元の安いモデル（Haiku など）に固定する。
- 子のモデルを検査して拒否するフック（`subagent-check`）は撤去する（機械的な強制は無くなる。利用者の判断）。

## Approach
- 利用者が決めた方針（2026-11-29）: ブランチ強制は全部撤去、subagent は「固定のエージェント定義と別提供元の入口だけ残す」、外部は「調査・レビュー・デバッグを外部、実装は安い自社モデル」、codex-trust は残す。
- 1 つの新しい spec `slim-phase2` で、撤去と縮小を行う。work-branch-flow と subagent-delegation の spec 文書は、撤去・縮小の結果に合わせて整理する（work-branch-flow の spec は feasibility-review と同じく削除、subagent-delegation は縮小後の姿に要件・設計を改訂するかこの spec に引き継ぐかを、要件・設計の段階で決める）。
- 検証できる前提（Claude Code で静的な定義の `model` が効くこと、`codex exec` を子として使えること）は、既存の PoC 文書（`.kiro/specs/subagent-delegation/poc/`）を再利用し、足りなければこの spec の PoC 文書に残す。

## Scope
- **In**: work-branch-gate 一式（フック 2 ファイル・登録・テスト・設定項目 `workflow.*`・spec 文書・steering と README の記述）の撤去。subagent-check フックの撤去。動的な定義の生成・設定 `subagents`・役割表の上書きと上限の撤去と、静的な定義への置き換え。delegate.mjs の簡素化（`--resolve-model` と役割表依存を外し、役割と提供元を固定にする）。区画の subagent の案内を数行にすること。更新コマンドで導入済みの導入先から、撤去した登録・配置物・古い定義・設定の項目が外れること（古い設定ファイルに `workflow`・`subagents` のキーが残っていても `update` が失敗しないこと）。
- **Out**: kiro-gate・install-freshness・codex-hook-trust（`codex-trust`）・install-cc-sdd・stop-notice-rules（導入のフックが使う）の変更。PoC 文書の書式。cc-sdd 本体の改変。ブランチ・PR の運用の代替機能を作ること。

## Boundary Candidates
- work-branch-flow の撤去（フック・登録・設定・spec 文書）
- subagent の仕組みの縮小（フック撤去・静的な定義・delegate.mjs の簡素化・区画の案内）
- 導入済みの導入先への反映（登録・配置物・設定の古い項目の扱い）

## Out of Boundary
- Codex のフックの承認の記録の仕組み（残す）。
- 導入・鮮度の検知・手順書の先読みのフックの変更。
- 区画の構造そのもの（Phase 1 で 3 節にした。subagent の節の本文だけを縮める）。

## Upstream / Downstream
- **Upstream**: installer-core（カタログ・導入の計画）、session-install、kiro-gate、codex-hook-trust、install-freshness（記録の指紋が変わる）、slim-phase1。
- **Downstream**: なし（この見直しで構成の縮小は終わる想定）。

## Existing Spec Touchpoints
- **Extends**: subagent-delegation（縮小）、work-branch-flow（撤去）。
- **Adjacent**: codex-hook-trust（`delegate.mjs` が付ける承認の省略の指定と `codex.trustHooks`）、install-freshness、visible-stop（フックが止めたときの文面。work-branch-gate の拒否が消える分の整理が要るかを確かめる）。

## Constraints
- 設定ファイルの互換: 既に導入済みの導入先の `.cc-sdd-bootstrap.json` に `workflow`・`subagents` のキーが残っていても、`update` が失敗せず、不要なキーを案内または無視する。
- 静的な定義の安いモデルは、提供元ごとの固定。使えるモデルの名前が変わる可能性があるため、定義の更新が導入の更新で届く形にする。
- トークン消費を抑えることが目的。新しい機能・設定項目は足さない。
