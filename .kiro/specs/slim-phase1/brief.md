# Brief: slim-phase1

## Problem
cc-sdd-bootstrap が CLAUDE.md・AGENTS.md に書き足す「運用の区画」が、1 ファイルあたり約 130 行・十数 KB あり、毎ターン読み込まれて入力トークンを大きく消費する。cc-sdd 標準の部分（英語の指示＋日本語出力の原則）と文体・言語が揃わず、同じ案内（`.kiro/steering/` を読む、フックが無い環境でも守る、など）が繰り返される。
さらに、設計の前に実現性を確かめる機能（feasibility-review）が、承認を止める強い規制を張っている。spec の作成段階でトークンを使い切り、実装（`/kiro-impl`）の前に契約の枠が尽きる。

## Current State
- 区画の文章は `lib/catalog.mjs` の関数と配置物 `agent-section-claude.md`・`agent-section-codex.md` が持ち、日本語。work-branch-flow・feasibility-review・subagent-delegation・kiro-gate・session-install の各案内が、それぞれ末尾に「フックが動かなくても文章で守る」「`.kiro/steering/` から読む」を繰り返している。
- feasibility-review は、フック `feasibility-gate`（`.agent-hooks/` に判定部と入口で約 560 行）、各 spec の `feasibility.md`（10 件）、区画の約 10 段落、設定・フック登録（`.claude/settings.json`・`.codex/hooks.json`）、テスト（約 1,700 行）から成る。

## Desired Outcome
- 運用の区画が、英語で、cc-sdd 標準の部分と重複せず、最小になる。フックで強制される内容は文章で繰り返さず、フックが効かない環境向けの「文章でも守る」説明も書かない。残すのは、フックでは表せない最小の案内（例: 子の分担の表）だけ。
- feasibility 機能が丸ごと無くなる: 設計・タスクの承認を止める関門がなく、`feasibility.md` を作らせる指示もない。spec の作成段階のトークンが減る。

## Approach
- 区画: `agent-section-*.md` と `catalog.mjs` の文章を英語で書き直す（cc-sdd は think English / output Japanese）。標準の CLAUDE.md の内容と重複する項目は挿入しない。両ツール（Claude Code・Codex）で同じ内容にする。
- feasibility 撤去: フックの配置物・登録・設定項目・区画の文章・テスト・spec 文書（feasibility-review と各 spec の `feasibility.md`）を取り除く。撤回した spec の文書は git の履歴に残るので develop から消す（2026-11-22 の撤回の前例に従う）。steering・roadmap の記述も整える。
- 2 段階の 1 段階目として行い、全体の見直し（下の Phase 2）は含めない。2 段階に分けたのは、トークンの消費を早く止めるため（利用者の判断、2026-11-29）。

## Scope
- **In**: 運用の区画の英語化・重複排除・最小化（Claude Code 用・Codex 用）、feasibility-gate の配置物・フック登録・テストの削除、feasibility-review spec と各 spec の `feasibility.md` の削除、これらに伴う catalog・package.json・設定・steering（tech・structure・roadmap）の更新、更新コマンドで既存の導入先から古い配置物・登録が外れること。
- **Out**: work-branch-flow・subagent-delegation・kiro-gate・install-freshness・codex-hook-trust のフックや仕組みそのものの縮小・削除（Phase 2）。PoC 文書の書式（poc-records）の見直し（feasibility の関門とは別で、PoC 文書自体は残す）。cc-sdd 本体の改変。

## Boundary Candidates
- 区画の文章（`agent-section-*.md`・`catalog.mjs` の区画の関数）
- feasibility の関門（`feasibility-gate*.mjs`・フック登録・設定）
- spec・steering の文書の整理（feasibility-review の削除、各 spec の `feasibility.md`、roadmap の経緯）

## Out of Boundary
- フックで強制する仕組みの設計変更。区画から文章を削る結果として、フックの挙動が変わってはならない（work-branch・kiro-gate の拒否理由の文面は、フック側の出力なので触らない）。
- 役割表・エージェント定義の見直し（Phase 2）。

## Upstream / Downstream
- **Upstream**: installer-core（区画の配置・フック登録の仕組み）、session-install（導入のたびの書き足し）、feasibility-review（撤去の対象）。
- **Downstream**: Phase 2（全体の見直し）。区画が小さくなった状態を土台に、残す・捨てる判断を行う。

## Existing Spec Touchpoints
- **Extends**: installer-core・session-install（区画の文章と配置）。
- **Adjacent**: work-branch-flow・subagent-delegation・kiro-gate（区画に案内を持つ。案内の部分だけを最小化し、仕組みは触らない）、poc-records（PoC 文書の書式。feasibility の関門が参照していた部分の整理だけ）、visible-stop（止めた理由を応答の文章で伝える仕組み。feasibility の拒否が消える分の整理が要るかを確かめる）。

## Constraints
- 区画は英語。ただし利用者向けの出力は日本語のまま（cc-sdd の原則）。
- 更新コマンドで、既に導入済みのリポジトリ（このリポジトリ・skyshare 等）から、feasibility のフック登録・配置物・区画の段落が外れること。
- 標準の CLAUDE.md の内容は導入時に cc-sdd が生成するため、重複の判定は「標準の文書にある項目は書かない」という方針で書く（標準側の文面に依存しすぎない）。
- 外部の動作に依存する前提（フック登録の削除の挙動など）は、cc-sdd-bootstrap 自身の運用に従い PoC か一次資料で確かめるが、feasibility の関門は撤去対象なので、手順の記録は PoC 文書だけに残す。
