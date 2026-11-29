# Design Document

## Overview
**Purpose**: 運用の区画（CLAUDE.md・AGENTS.md の末尾に書き足す部分）を英語・最小にし、feasibility 機能を撤去して、spec の作成・毎ターンの読み込みで消費するトークンを減らす。
**Users**: cc-sdd-bootstrap を導入した各リポジトリの利用者と、その指揮役のエージェント。
**Impact**: 区画は現状の約 130 行（日本語）から、空行を除いて 40 行以下（英語）になる。feasibility の関門（フック）と記録が無くなり、設計・タスクの承認を止める入力の停止が起きなくなる。

### Goals
- 区画を英語・標準の文書と重複なし・最小にする（要件 1〜3）。
- feasibility の関門・記録・案内・設定・テスト・spec 文書を撤去する（要件 4）。
- 更新コマンド 1 回で導入済みの導入先に反映される（要件 5）。

### Non-Goals
- フックの判定・拒否の文面・設定項目の変更（work-branch・kiro-gate・subagent-check など）。
- 役割表の見直し・サブエージェント機構の縮小（Phase 2）。
- 他の spec の過去の文書（requirements・design・tasks・poc）の書き換え。

## Boundary Commitments

### This Spec Owns
- 運用の区画の文章（`lib/catalog.mjs` の `agentSections` と、そこから生成される配置物 `agent-section-*.md`）。
- feasibility の関門の撤去（`catalog.hooks`・`catalog.files`・`package.json` の `files`・配置物・テスト）。
- feasibility に関する spec 文書（feasibility-review spec と各 spec の `feasibility.md`）と steering・README の記述の整理。

### Out of Boundary
- フックの出力文面（`*-rules.mjs`）、役割表（`subagent-roles.mjs`）、`delegate.mjs`。
- `AGENT_SECTION_MARKERS`（目印の行）の文面。
- 他の spec の文書の書き換え。

### Allowed Dependencies
- 既存の導入の仕組み（`lib/plan.mjs` の計画・`lib/hooks-merge.mjs` の印のあるフックの置き換え）をそのまま使う。変更しない。

### Revalidation Triggers
- 区画の目印の行を変えるとき（古い区画を見つけられなくなる）。
- フックの拒否の文面が、区画で削る案内を含まなくなったとき（要件 3.1 の前提が崩れる）。

## Architecture

### Existing Architecture Analysis
- 区画は `catalog.agentSections`（id ごとに claude・codex の文章）を、`lib/plan.mjs` の `renderAgentSection` が結合して `agent-section-<tool>.md` に出力し、導入のたびに CLAUDE.md・AGENTS.md の目印の間へ書かれる。
- フックの登録は `mergeHooks` が「`/.agent-hooks/cc-sdd-bootstrap/` を含む自分の印のある項目」をすべて外してからカタログの内容を書き直す。配置ディレクトリの中でカタログに無いファイルは、更新で削除される（`lib/plan.mjs` の `deployDirFiles`）。
- したがって、カタログから feasibility を外せば、要件 5.1・5.2 の「導入済みの導入先から外れる」挙動は既存の仕組みで満たされる。新しい取り除きの処理は作らない。

### Architecture Pattern & Boundary Map
```mermaid
flowchart LR
  Cat[catalog.mjs agentSections hooks files] --> Plan[plan.mjs]
  Plan --> Sec[agent-section-*.md]
  Plan --> Hooks[settings.json hooks.json]
  Plan --> Del[古い配置物を削除]
```
- 変更するのは左端の入力（カタログ）だけ。計画・結合・フック統合の処理は変えない。

### Technology Stack
| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| CLI / 配置物 | Node.js 22・ESM（`.mjs`） | 既存のまま | 外部パッケージなし |
| テスト | `node --test` | 区画・カタログ・更新の確認 | 既存のテストの更新と削除 |

## 区画の新しい構成

目印の行は変えない（`startsWith` で古い区画を見つけるため。変えると導入済みの導入先で区画が二重になる）。区画の本文は英語・空行を除いて 40 行以下とし、`agentSections` を次の 3 つにまとめる。

| id | 残す内容（英語） | 削る内容 |
|---|---|---|
| `bootstrap-intro` | 区画とデプロイ先を直接編集しない（1 行）。プロジェクト独自の決まりは `.kiro/steering/` から読む（区画全体で 1 回だけ） | 他の節に繰り返していた steering の案内、`kiro-` 独自スキルを置かない注意 |
| `kiro-skills` | 一覧に載らないスキルは `.claude/skills/<名前>/SKILL.md`（Codex は `.agents/skills/`）を直接読んで手順を最後まで実行する、手順書が見つからなければ作業を進めない（2〜3 行）。依頼の種類とスキルの対応を 1 行にまとめる | 表の形式、フックが拒否する理由の説明、Codex のフックの承認の長い説明、フックが動かない環境向けの説明 |
| `subagent-delegation` | 役割表（指揮役の格ごとの実装・レビュー/デバッグ・調査の既定のモデル）、`delegate.mjs --resolve-model` による名前の取得、別の提供元の入口の呼び方、起動の書き方（Claude は `subagent_type`、Codex は `agent_type`・`model`・`reasoning_effort`）、指示のファイルの置き場、書き込みは 1 つずつ | 推論量の選び方の長い目安、作業の流れの説明、拒否時の再起動の手順、同じ提供元に切り替えるときの許可の説明（フックの案内と `delegate.mjs` の出力が既に伝える） |

前の `session-install`・`work-branch-flow`・`feasibility-review` の節は削除する。
- `session-install`（導入の再試行コマンド）: フックの停止の案内が伝える内容かを実装の最初に確かめ、伝えていなければ `bootstrap-intro` に 1 行だけ残す。
- `work-branch-flow`: 作業ブランチの確保と検証後の PR は、フックの拒否・案内の文面が伝える。区画には書かない。
- `feasibility-review`: 撤去する。

両ツールの区画は、スキルの呼び方（`/` と `$`）・スキルの置き場・起動の書き方以外は同じ文章にする。Claude 用と Codex 用を別々に書かず、共通の部分を 1 か所で組み立てる。

## File Structure Plan

### Modified Files
- `lib/catalog.mjs` — `agentSections` を上の 3 つに置き換え（英語）。`feasibilityReviewSection`・`workBranchFlowSection`・`session-install` 節・ `kiroGateTable`・長い役割表の文章を整理。`hooks` から `feasibility-gate.mjs` の登録を外す。`files` から 2 ファイルを外す。
- `package.json` — `files` から `feasibility-gate.mjs`・`feasibility-gate-rules.mjs` を外す。
- `.claude/settings.json`・`.codex/hooks.json`・`.agent-hooks/cc-sdd-bootstrap/agent-section-*.md`・`install-record.json` — このリポジトリ自身への更新コマンドの適用で再生成する（手で編集しない）。
- `test/catalog.test.mjs`・`test/cli.test.mjs` — feasibility の区画・登録に関する確認を、新しい区画（行数・言語・重複なし・feasibility 語が無いこと）と登録が無いことの確認に置き換える。
- `.kiro/steering/tech.md`・`structure.md`・`roadmap.md` — feasibility の関門・記録の記述を外す（roadmap は経緯に撤去の記録を足す）。`structure.md` の PoC 文書の節は、`feasibility.md` の根拠の表への言及を外し、PoC 文書の置き場と書式だけを残す。
- `README.md` — 区画に関する記述が、新しい最小の区画と合っているかを確かめて直す。
- `.kiro/specs/slim-phase1/requirements.md` — 要件 3.4（行数の数え方）・6.2（範囲）を、この設計に合わせて明確にした。

### Deleted Files
- `.agent-hooks/cc-sdd-bootstrap/feasibility-gate.mjs`・`feasibility-gate-rules.mjs`
- `test/feasibility-gate.test.mjs`・`feasibility-gate-rules.test.mjs`・`feasibility-gate-worktree.test.mjs`・`feasibility-records.test.mjs`
- `.kiro/specs/feasibility-review/` 一式
- `.kiro/specs/*/feasibility.md`（`slim-phase1` のものを含む。この spec の完了時に最後に消す）

`stop-notice-rules.mjs` は `install-cc-sdd.mjs` も使うので残す。

## System Flows
更新コマンドの流れは変えない。導入先で `update` を実行すると、(1) カタログから feasibility の登録が消え、`mergeHooks` が印のある項目を置き換えるので登録が外れる、(2) 配置ディレクトリにあるカタログに無いファイルが削除される、(3) 配置物の区画の文章が新しくなり、次の入力で導入のフックが CLAUDE.md・AGENTS.md の区画だけを書き直す（`update` 自体は文書を書き換えない）。更新した設定ファイルと削除した配置物は、既存の更新の出力（`更新`・`削除` の行）に出る。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1–1.3 | 英語化・両ツールで同じ内容 | `catalog.mjs` の区画の組み立て | `agentSections` | 区画の生成 |
| 2.1–2.3 | 標準との重複排除・案内は 1 回 | `bootstrap-intro`・`kiro-skills` | 同上 | 同上 |
| 3.1–3.3 | フック向けの説明を削る・残すのは分担表と起動手順 | `subagent-delegation` | 同上 | 同上 |
| 3.4 | 空行を除き 40 行以下 | 区画の行数のテスト | `test/catalog.test.mjs` | — |
| 3.5 | フックの挙動を変えない | `*-rules.mjs` を変更しない | — | — |
| 4.1・4.4 | 関門と設定項目の撤去 | `catalog.hooks`・`files`・`package.json` | — | — |
| 4.2 | 区画に feasibility の案内が無い | 区画のテスト | — | — |
| 4.3 | 実現性を理由に入力を止めない | フック登録の撤去 | — | — |
| 4.5・4.6 | spec 文書・テスト・steering の撤去 | 削除ファイル・steering の更新 | — | — |
| 5.1–5.6 | 導入済みの導入先への反映 | 既存の `mergeHooks`・`computePlan` | 既存 | 更新コマンド |
| 6.1–6.3 | 整合 | `npm test`・自己適用 | — | — |

## Components and Interfaces
新しい部品は作らない。

| Component | Intent | Requirements |
|-----------|--------|--------------|
| `catalog.agentSections`（3 つ） | 区画の本文を英語で持つ。共通の部分を 1 か所で組み立て、ツールごとの違いだけを差し込む | 1〜3 |
| `catalog.hooks`・`catalog.files` | feasibility の登録と配置物を持たない | 4.1・4.3・5 |

設定項目: feasibility の関門は設定項目を持っていない（`config-schema.mjs` に feasibility のキーは無い）。要件 4.4 は「持たないことの確認」だけで足りる。

## Error Handling
- 導入先に feasibility の登録・配置物が既に無いときも、更新は成功する（`mergeHooks` は印のある項目の置き換えで、無ければ何も外さない。要件 5.6）。
- 利用者が書いた他のフックは `mergeHooks` が保つ（要件 5.4）。

## Testing Strategy
- **区画（catalog.test）**: 区画の本文が英語であること（日本語の文字を含まない。目印の行を除く）、空行を除き 40 行以下、両ツールで同じ項目、steering の案内が 1 回だけ、`feasibility`・`PoC`・「フックが動かない」趣旨の文を含まないこと（要件 1〜4.2）。
- **フック登録（catalog.test）**: 登録に `feasibility-gate.mjs` が無く、配布する `files` と `package.json` の `files` が一致する（4.1）。
- **更新の反映（cli.test の e2e）**: feasibility の登録・配置物・古い区画を持つ導入先の写しに `update` を適用し、登録が外れ、配置物が削除され、区画が新しくなり、利用者の他のフックが残ること、feasibility が無い導入先でも成功すること（5.1〜5.6）。
- **挙動不変（既存のテスト）**: work-branch-gate・kiro-gate・subagent-check のテストが変更なしで成功する（3.5）。
- **全体**: `npm test`（6.1）、自己適用後に区画が要件を満たし登録が無いこと（6.3）。
- 前提の確認: フックの停止の案内（install・work-branch・kiro-gate）が、区画から削る案内（再試行のコマンド・ブランチ・PR）を伝えていることを、実装の最初に該当するテストと出力で確かめる（3.1 の前提）。
