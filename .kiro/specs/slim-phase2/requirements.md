# Requirements Document

## Project Description (Input)
work-branch-flow（作業ブランチの強制と検証後の PR の案内）を全部撤去し、subagent-delegation を「静的なエージェント定義と別提供元の入口（delegate.mjs）だけ」に縮小する。調査・レビュー・デバッグは外部の提供元に任せ、実装は安い自社モデルに固定する。codex-trust・kiro-gate・install-freshness は残す。詳細は `.kiro/specs/slim-phase2/brief.md` を参照。

## Introduction
cc-sdd-bootstrap の仕組みが大きく複雑になり、cc-sdd 本来の動きを冗長にしている。Phase 1 で区画と feasibility を整理したのに続き、この spec は、ブランチ・PR の強制（work-branch-flow）を撤去し、サブエージェントの仕組み（subagent-delegation）を最小に縮める。目的は、cc-sdd 本来の動きを保ったまま、トークンの消費を抑えること。

## Boundary Context
- **In scope**: work-branch-flow の撤去、子のモデルを拒否する仕組みの撤去、設定からの動的な定義の生成の撤去と静的な定義への置き換え、別の提供元の入口の簡素化、区画のサブエージェントの案内の縮小、導入済みの導入先への反映。
- **Out of scope**: kiro-gate・install-freshness・codex-hook-trust（Codex のフックの承認の記録）・導入のフックの挙動の変更。ブランチと PR の運用の代替機能。cc-sdd 本体の改変。PoC 文書の書式。
- **Adjacent expectations**: 残るフックの拒否・案内の文面（導入の停止の案内・手順書の先読み・鮮度の案内）は、これまでどおり届く。Codex のフックの承認の記録は、残るフックの構成に合わせて最新になる。モデルの段階（以降「格」）は、既存の分類（格 1＝最も安い段階、格 2＝中間の段階。Claude は Haiku・Sonnet、Codex は Luna・Terra に当たる）を使う。

## Requirements

### Requirement 1: ブランチと PR の強制の撤去
**Objective:** As a 利用者, I want cc-sdd-bootstrap が作業ブランチや PR を強制しないでほしい, so that cc-sdd 本来の動きに別の規則が重ならない

#### Acceptance Criteria
1. The 導入コマンド shall 作業ブランチの強制と検証後の PR の案内に関するフックの配置物と登録を、導入の対象にしない。
2. When `/kiro-discovery`・`/kiro-spec-init`・`/kiro-spec-quick`・`/kiro-spec-batch`・`/kiro-impl`・`/kiro-validate-impl` が入力されたとき、the 導入先のフック shall 現在のブランチや PR の有無を理由に入力・ツールの起動・応答の終了を止めない。
3. The 設定ファイルの定義 shall 作業ブランチと PR の運用に関する項目（`workflow.branchGate`・`workflow.prAfterValidate`・`workflow.baseBranches`）を持たない。
4. The リポジトリ shall work-branch-flow の spec 文書と、作業ブランチの関門のテストを持たない。
5. The steering 文書と README shall 作業ブランチの関門を現行の仕組みとして述べない（過去の経緯を述べる roadmap の履歴を除く）。

### Requirement 2: 子のモデルを拒否する仕組みの撤去
**Objective:** As a 利用者, I want 子のエージェントの起動をフックが拒否しないでほしい, so that 仕組みが小さくなり、起動の手間が減る

#### Acceptance Criteria
1. The 導入コマンド shall 子のエージェントの起動時に動くフック（未指定・指揮役と同じモデルの拒否）の配置物と登録を、導入の対象にしない。
2. When 子のエージェントが起動されたとき、the 導入先のフック shall 子のモデルや推論量を理由に起動を拒否しない。

### Requirement 3: 静的なエージェント定義
**Objective:** As a 利用者, I want 子のエージェントの定義が、設定に依らず安いモデルに固定されていてほしい, so that cc-sdd がそのまま Agent ツールで子を起動しても、指揮役と同じ高いモデルにならない

#### Acceptance Criteria
1. The 導入コマンド shall Claude Code 用に、役割（実装・レビュー・デバッグ・調査）ごとに 1 つ、計 4 つのエージェント定義を配置する。
2. The 導入コマンド shall Codex 用に、実装の役割の定義を 1 つ配置する。
3. The 実装の定義 shall 格 1 のモデルを固定して使い、必要な編集とテストの実行ができる。
4. The レビューとデバッグの定義（Claude Code 用） shall 格 2 のモデルを固定して使い、読み取り専用である。
5. The 調査の定義（Claude Code 用） shall 格 1 のモデルを固定して使い、読み取り専用である。
6. The 導入コマンド shall エージェント定義の内容を、設定ファイルの値や指揮役のモデルから変えない。
7. When 更新コマンドが実行されたとき、the 導入コマンド shall 以前に配置した他のエージェント定義（役割表から生成していた旧い定義）を取り除く。

### Requirement 4: 別の提供元の入口の簡素化
**Objective:** As a 指揮役のエージェント, I want 調査・レビュー・デバッグを別の提供元（Codex・Claude の別 CLI）へ簡単に任せたい, so that 指揮役のトークンを減らせる

#### Acceptance Criteria
1. When 調査・レビュー・デバッグの役割と指示のファイルを指定して入口が呼ばれたとき、the 入口 shall 指揮役の提供元とは別の提供元の CLI を、読み取り専用の設定で起動し、結果を返す。
2. The 入口 shall 指揮役のモデルの指定を要求せず、役割と提供元の対応を固定として扱う（調査は格 1、レビューとデバッグは格 2 のモデル）。
3. The 入口 shall モデル名を求めるための引数（`--resolve-model`）と、設定による役割表の上書き・上限を持たない。
4. If 別の提供元の CLI が使えないとき、then the 入口 shall 理由を示して終了し、同じ提供元の静的な定義を使うよう案内する。
5. Where 設定 `codex.trustHooks` が false でない、the 入口 shall Codex の子の起動に、承認の確認を省く指定を付ける（現状の挙動を保つ）。
6. The 入口 shall 実装の役割を別の提供元へ委任しない（実装は同じ提供元の静的な定義が担う）。

### Requirement 5: 区画のサブエージェントの案内
**Objective:** As a 利用者, I want 区画のサブエージェントの案内が短くあってほしい, so that 毎ターンの読み込みが減る

#### Acceptance Criteria
1. The 運用の区画 shall サブエージェントの案内を、役割の分担（実装は同じ提供元の静的な定義、調査・レビュー・デバッグは別の提供元の入口を使えるときは積極的に使う）と、入口の呼び方に限って書く。
2. The 運用の区画 shall サブエージェントの節を、目印の行と空行を除いて 8 行以下に収める。
3. The 運用の区画 shall 役割表（指揮役の格ごとのモデルの表）、推論量の選び方、`--resolve-model` に関する記述を含まない。
4. The 運用の区画 shall 全体で、目印の行と空行を除いて 20 行以下に収める（現状は 22 行）。
5. The 運用の区画 shall Claude 用と Codex 用で、スキルの呼び方・置き場・起動の書き方以外は同じ内容にする。

### Requirement 6: 設定ファイルの互換
**Objective:** As a 導入済みリポジトリの利用者, I want 古い設定ファイルのままでも更新が失敗しないでほしい, so that 設定を手で直さずに更新できる

#### Acceptance Criteria
1. The 設定ファイルの定義 shall 子の役割表に関する項目（`subagents`）を持たない。
2. If 導入先の設定ファイルに `workflow` または `subagents` のキーが残っているとき、then the 導入コマンド shall 更新を失敗させず、不要になったキーが残っていることを利用者に案内する。
3. While 設定ファイルに不要なキーが残っているとき、the 導入コマンド shall それらのキーとその値を使わず、変更もしない（欠けている現行の項目の既定値を補う従来の動作は、不要なキーの有無に関わらず行う）。

### Requirement 7: 導入済みの導入先への反映
**Objective:** As a 導入済みリポジトリの利用者, I want 更新コマンドを 1 回実行すれば古い仕組みが外れてほしい, so that 手作業の後始末が要らない

#### Acceptance Criteria
1. When 導入済みのリポジトリで更新コマンドが実行されたとき、the 導入コマンド shall Claude Code と Codex の両方のフックの登録から、作業ブランチの関門と子のモデルを拒否するフックの項目だけを外す。
2. When 更新コマンドが実行されたとき、the 導入コマンド shall 以前に配置した上記 2 つのフックの配置物を取り除く。
3. While 導入先に利用者が書いた他のフックの登録があるとき、the 導入コマンド shall それらを変更しない。
4. When 更新コマンドが完了したとき、the 導入コマンド shall 更新した設定ファイルと取り除いた配置物を利用者に表示する。
5. When 更新コマンドが実行されたとき、the 導入コマンド shall Codex のフックの承認の記録を、残るフックの構成に合わせて最新にする。
6. If 導入先に撤去対象の登録・配置物が最初から無いとき、then the 導入コマンド shall エラーにせず、残りの更新を続ける。

### Requirement 8: 残す仕組みの不変
**Objective:** As a 利用者, I want 残す仕組みの挙動が変わらないでほしい, so that 縮小が別の機能の退行にならない

#### Acceptance Criteria
1. The 導入コマンド shall 導入のフック・手順書の先読み（kiro-gate）・鮮度の検知・Codex のフックの承認の記録の判定・拒否の文面・設定項目（`ccSdd`・`codex.trustHooks`）の挙動を変えない。
2. When 全体のテスト（`npm test`）を実行したとき、the リポジトリ shall すべて成功する。
3. The リポジトリ shall 撤去したフック・配置物・設定項目・定義を参照するコード・テスト・steering・README を残さない（過去の経緯を述べる roadmap の履歴と、他の spec の過去の文書を除く）。
4. When このリポジトリ自身に更新コマンドを適用したとき、the 導入コマンド shall 区画が要件 5 を満たし、撤去したフックが登録されていない状態にする。
