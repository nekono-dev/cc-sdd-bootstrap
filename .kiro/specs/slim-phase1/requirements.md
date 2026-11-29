# Requirements Document

## Project Description (Input)
運用の区画（CLAUDE.md・AGENTS.md の末尾に書き足す部分）を、英語・標準の文書との重複なし・最小の内容に書き直し、フックが効かない環境向けの重複説明を削る。あわせて feasibility 機能（関門のフック・設定・区画の文章・テスト・feasibility-review spec と各 spec の feasibility.md）を撤去する。詳細は `.kiro/specs/slim-phase1/brief.md` を参照。

## Introduction
cc-sdd-bootstrap が導入先の CLAUDE.md・AGENTS.md に書き足す「運用の区画」は、毎ターン読み込まれて入力トークンを大きく消費している。また、設計・タスクの承認を止める feasibility の関門は、spec の作成段階でトークンを使い切らせている。この spec は、区画を英語・重複なし・最小にし、feasibility 機能を撤去することで、トークンの消費を早く止める（全体の見直しは別の段階で行う）。

## Boundary Context
- **In scope**: 運用の区画の文章（Claude Code 用・Codex 用）の書き直し、feasibility の関門・記録・区画の文章・設定・テストの撤去、導入済みの導入先への更新の反映。
- **Out of scope**: work-branch-flow・subagent-delegation・kiro-gate・install-freshness・codex-hook-trust の仕組み（フックの判定・拒否の文面・役割表）の縮小や削除、PoC 文書の書式（poc-records）の廃止、cc-sdd 本体の改変。
- **Adjacent expectations**: フックが出す拒否・案内の文面は、これまでどおり利用者・エージェントに届く。区画から文章を削ってもフックの挙動は変わらない。標準の CLAUDE.md・AGENTS.md は cc-sdd の導入が生成するもので、この spec は書き換えない。

## Requirements

### Requirement 1: 運用の区画の英語化
**Objective:** As a 利用者, I want 区画が cc-sdd の標準の文書と同じ言語で書かれてほしい, so that 文書の言語が揃い、読み込みのトークンが減る

#### Acceptance Criteria
1. The 導入コマンド shall 運用の区画（Claude Code 用・Codex 用の両方）の文章を英語で書く。
2. The 導入コマンド shall 区画の文章を、Claude Code 用と Codex 用で内容を揃え、スキルの呼び方の記号（`/` と `$`）だけを変える。
3. The 運用の区画 shall エージェントが利用者へ出す応答の言語を、日本語（cc-sdd の原則）のまま妨げない。

### Requirement 2: 標準の文書との重複の排除
**Objective:** As a 利用者, I want 標準の CLAUDE.md・AGENTS.md に書かれている内容が区画で繰り返されないでほしい, so that 同じ案内を二重に読み込まない

#### Acceptance Criteria
1. The 運用の区画 shall 標準の文書が既に述べている項目（スキルの一覧と使い分け、steering の読み込み、`/kiro-*` の流れ、spec の承認の流れなど）を書かない。
2. The 運用の区画 shall 同じ案内（例: プロジェクト独自の決まりを `.kiro/steering/` から読む）を、1 つの区画の中で 1 回だけ書く。
3. When 標準の文書にスキルの一覧に載らないスキルを直接読む手順の案内が無いとき、the 運用の区画 shall その手順を 1 回だけ、短く書く。

### Requirement 3: フック向けの重複説明の削減
**Objective:** As a 利用者, I want フックで強制される内容を文章で繰り返してほしくない, so that 区画が最小になる

#### Acceptance Criteria
1. The 運用の区画 shall フックの拒否や案内の文面が既にエージェントへ伝える決まり（作業ブランチの確保、手順書の先読みの停止の理由と進め方など）を、文章で繰り返さない。
2. The 運用の区画 shall 「フックが動かない環境でも運用を文章で守ってください」という趣旨の説明を含まない。
3. The 運用の区画 shall フックの拒否の文面からは得られない案内（子のエージェントへの分担の表と、その起動の手順の要点）だけを、必要な範囲で残す。
4. The 運用の区画 shall 1 つのツールの区画あたり、目印の行と空行を除いて 40 行以下に収まる（現状は約 130 行）。
5. When 区画から文章を削ったとき、the 導入コマンド shall フックの判定・拒否の文面・設定項目の挙動を変えない。

### Requirement 4: feasibility 機能の撤去（記録・関門・区画の文章）
**Objective:** As a 利用者, I want 設計やタスクの承認を止める実現性の関門を無くしたい, so that spec の作成段階でトークンを使い切らない

#### Acceptance Criteria
1. The 導入コマンド shall feasibility の関門（フックの配置物とその登録）を、導入の対象にしない。
2. The 運用の区画 shall 実現性の記録（`feasibility.md`）・判定・PoC を根拠にする確認など、feasibility に関する案内を含まない。
3. When `/kiro-spec-tasks`・`/kiro-spec-quick`・`/kiro-spec-batch`・`/kiro-impl` が入力されたとき、the 導入先のフック shall 実現性の記録の有無や判定を理由に入力を止めない。
4. The 設定ファイルの定義 shall feasibility の関門に関する項目を持たない。
5. The リポジトリ shall feasibility-review の spec 文書と、各 spec の `feasibility.md`、feasibility の関門のテストを持たない。
6. The steering 文書（tech・structure・roadmap） shall feasibility の関門と記録を、現行の仕組みとして述べない。

### Requirement 5: 導入済みの導入先への反映
**Objective:** As a 導入済みリポジトリの利用者, I want 更新コマンドを 1 回実行すれば古い関門と区画が外れてほしい, so that 手作業の後始末が要らない

#### Acceptance Criteria
1. When 導入済みのリポジトリで更新コマンドが実行されたとき、the 導入コマンド shall Claude Code と Codex の両方のフックの登録から、feasibility の関門の項目だけを外す。
2. When 更新コマンドが実行されたとき、the 導入コマンド shall 以前に配置した feasibility の関門の配置物を取り除く。
3. When 更新コマンドが配置物の区画の文章を新しくしたとき、the 導入先のフック shall 次の入力で CLAUDE.md・AGENTS.md の運用の区画だけを新しい本文に書き換える。
4. While 導入先に利用者が書いた他のフックの登録があるとき、the 導入コマンド shall それらを変更しない。
5. When 更新が完了したとき、the 導入コマンド shall 更新した設定ファイルと取り除いた配置物を利用者に表示する。
6. If 導入先に feasibility の関門の項目が無いとき、then the 導入コマンド shall エラーにせず、残りの更新を続ける。

### Requirement 6: 撤去後の整合
**Objective:** As a 開発者, I want 撤去しても他の仕組みが壊れていないことを確かめたい, so that 撤去が別の機能の退行にならない

#### Acceptance Criteria
1. When 全体のテスト（`npm test`）を実行したとき、the リポジトリ shall すべて成功する。
2. The リポジトリ shall 削除した配置物・フック登録・設定項目を参照するコード・テスト・steering・README を残さない（過去の経緯を述べる roadmap の履歴と、他の spec の過去の文書を除く）。
3. When このリポジトリ自身に更新コマンドを適用したとき、the 導入コマンド shall 区画が要件 1〜3 を満たし、feasibility の関門が登録されていない状態にする。
