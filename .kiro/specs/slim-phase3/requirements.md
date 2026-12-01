# Requirements Document

## Project Description (Input)
`uninstall`（取り外し）のために作られた構造が、エージェントの読む文書（CLAUDE.md・AGENTS.md の運用の区画）の分量とノイズを増やしている恐れがある。取り外しの機能を撤去し、区画の目印の行と「編集しない」案内を無くす。詳細は `.kiro/specs/slim-phase3/brief.md` を参照。

## Introduction
cc-sdd-bootstrap の運用の区画は、取り外しの範囲を示す目印の行と、編集を戒める案内文を持つ。これらは実作業に要らず、エージェントが毎回読む文書を長くしている。この spec は、取り外しの機能（`uninstall`）と、その目的で作られた目印・案内文を撤去し、区画を運用の案内だけにする。取り外しは利用者が git と手作業で行う。あわせて、BRW（branch-release-workflow）1.5.0 への更新で不要になった設定の記述を整理する。

## Boundary Context
- **In scope**: `uninstall` の操作とその説明の撤去、CLAUDE.md・AGENTS.md の区画の目印と「編集しない」案内の撤去、区画の有無と古さの判定の文面での実施、古い区画（目印あり）を持つ導入先の新しい形への移行、`.cc-sdd-bootstrap.json` の廃止済みの項目の削除差分の取り込み、steering・README の記述の更新。
- **Out of scope**: BRW 自体の改変、`.gitignore` の目印の撤去、フックの登録を見分ける印の撤去、cc-sdd 本体の改変、kiro-gate・install-freshness・codex-trust の挙動の変更、取り外しの代替機能の提供。
- **Adjacent expectations**: `init`・`update` は、これまでどおり導入物の配置・更新を行う。導入のフックは、導入物が揃っていれば入れ直しを省く現在の動作を保つ。区画の案内の文面（運用の案内の内容）は、この spec では変えない。後続の delegate-enforcement が同じ区画の文章を書き換えるため、この spec が先に完了する。

## Requirements

### Requirement 1: 取り外し機能の撤去
**Objective:** As a 利用者, I want 取り外しの機能が無くなってほしい, so that コマンドと文書が小さくなり、取り外しのための構造が残らない

#### Acceptance Criteria
1. The 導入コマンド shall 操作として `init` と `update` だけを受け付ける。
2. If `uninstall` が指定されたとき, then the 導入コマンド shall 何も変更せず、使える操作（`init`・`update`）を示して終了する。
3. The 導入コマンドの使い方の表示 shall `uninstall` を含まない。
4. The README shall `uninstall` の説明と、取り外しを前提にした記述（取り外しで保持するもの・取り外しの中止の条件など）を持たない。
5. The steering 文書 shall 取り外しを現行の機能として述べない（過去の経緯を述べる roadmap の履歴を除く）。
6. The リポジトリ shall 取り外し専用の処理とそのテストを持たない。

### Requirement 2: 運用の区画の簡素化
**Objective:** As a エージェントを使う利用者, I want CLAUDE.md・AGENTS.md の運用の区画から目印と「編集しない」案内が無くなってほしい, so that エージェントが毎回読む文書が短くなり、ノイズが減る

#### Acceptance Criteria
1. The 導入コマンドと導入のフック shall CLAUDE.md・AGENTS.md の運用の区画に、開始・終了を示す目印の行を書かない。
2. The 運用の区画 shall 「この区画は導入で書き足される」「導入物を直接編集しない」という趣旨の案内文を含まない。
3. The 運用の区画 shall 運用の案内（手順書の先読み・手順書の読み方・依頼の種類と手順書の対応・サブエージェントの使い方）の内容を保つ。
4. The 導入のフック shall 区画が入っているかを、区画の文面から判定する。
5. When 区画の文面が配置物の区画の文章と違うとき, the 導入のフック shall cc-sdd を入れ直し、標準の文書ごと作り直したうえで区画を書き足す。
6. The 導入物 shall 区画だけを書き直す処理を持たない。

### Requirement 3: 古い形の区画からの移行
**Objective:** As a 既に導入済みの利用者, I want 目印のある古い区画が新しい形に移ってほしい, so that 更新後に区画が二重になったり、古い目印が残ったりしない

#### Acceptance Criteria
1. When 導入済みの導入先で目印のある古い区画が見つかったとき, the 導入のフック shall 区画を古いものとして扱い、cc-sdd を入れ直して目印のない新しい形の区画に作り直す。
2. When `update` が実行されたとき, the 導入コマンド shall 配置物と運用の区画の文章を新しい形に更新する。
3. After 移行が完了した後, the 導入先の CLAUDE.md・AGENTS.md shall 運用の区画を 1 つだけ持ち、目印の行を含まない。
4. If 移行に失敗したとき, then the 導入のフック shall 理由と再試行の方法を示して次の入力を止める（現在の導入の失敗の扱いと同じ）。
5. While 区画が新しい形で既に入っているとき, the 導入のフック shall cc-sdd を入れ直さない。

### Requirement 4: 保持するもの
**Objective:** As a 利用者, I want 取り外しの撤去が他の動作に影響しないでほしい, so that 導入・更新・フックの動作がこれまでどおり使える

#### Acceptance Criteria
1. The 導入コマンド shall `.gitignore` の目印の行で囲んだ区画を、これまでどおり作成・更新する。
2. The 導入コマンド shall フックの登録を、これまでどおり自分の印のある項目だけを書き換え、利用者の他のフック設定を保つ形で更新する。
3. The 導入コマンド shall Codex のフックの承認の記録を、`init` と `update` でこれまでどおり書く。
4. The 設定ファイル shall `ccSdd.version`・`ccSdd.lang`・`codex.trustHooks` の項目を保つ。
5. Where 設定ファイルに廃止済みの項目（`workflow`・`subagents`）が残っているとき, the 導入コマンド shall それらを読まず書き換えず、`update` の完了時に残っていることを案内する。

### Requirement 5: 設定とリポジトリの整理
**Objective:** As a リポジトリの管理者, I want BRW の更新と廃止済みの設定の整理がリポジトリの状態に反映されてほしい, so that 不要な記述が残らない

#### Acceptance Criteria
1. The `.cc-sdd-bootstrap.json` shall 廃止済みの項目（`workflow`・`subagents`）を持たない。
2. The steering 文書 shall BRW の宣言の `autoApprove` を現行の記述として必要とせず、BRW 1.5.0 の既定（省略で確認を省く）に合わせた記述にする。
3. The リポジトリ shall このリポジトリ自身の導入物（`.claude/settings.json`・`.codex/hooks.json`・CLAUDE.md・AGENTS.md の区画）を、新しい形に更新した状態にする。
4. The `.codex/hooks.json` shall BRW のフック定義を持たない。
