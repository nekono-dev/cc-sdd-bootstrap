# Roadmap

## Overview

cc-sdd（Kiro 方式の仕様駆動開発のスキル集）の運用一式を、1 コマンドで任意のリポジトリへ配置・更新する。大目的は次の 3 つだけで、これに効かない仕組みは持たない（2026-11-22、利用者の指示）。

1. **cc-sdd のスキルをリポジトリに再複製しない**: 導入物はコミットせず、固定版で入れる。
2. **cc-sdd を使い漏らさないワークフローを、フックと各ハーネスで強制する**: cc-sdd のスキルが無い初回でも `/kiro-*` を確実に使える。指揮役（会話を進めるメインのエージェント）は Claude Code と Codex の両方を対象にする（Claude Code のトークンを使い切ったときの回避策にもなる）。
3. **skyshare で採用した仕組みを抽象化・機械化する**: サブエージェントのモデルの決まりと、別ベンダのサブエージェントの積極的な利用。厳密さのためにコードを増やすことではない。

完成したら、このリポジトリ自身と skyshare に適用する（skyshare の移行手順はこのプロジェクトでは扱わない）。

## Approach Decision

- **Chosen**: 配置方式を続け、各部品を最小の核に削る（2026-11-22 の単純化の discovery で決定）。「何を使わせるか」は短い文章（cc-sdd の標準の文書として作り直す CLAUDE.md・AGENTS.md の末尾に書き足す運用の区画）と役割表、「使い漏らしを止める箇所」は薄いフック、「別ベンダの実行」は既存の CLI（`codex exec`・`claude -p`）に任せる。初回の確実な導入は、クラウドでは環境の準備スクリプト（起動前）、手元では最初の入力時のフックで行う。
- **Why**: 2026-11-18 の方針で進めた結果、厳密さのための仕組みが膨らんだ（下の「単純化の決定」）。手作業の運用（CLAUDE.md の `codex exec` の直呼び）は問題なく回っており、機械化はその形を写せば足りる。
- **Rejected alternatives**:
  - プラグイン方式（フックをプラグインに持たせる）: 環境の準備直後から動く保証が無い（このリポジトリでも、プロジェクトの設定で有効にしただけのプラグインは未導入のままだった。2026-11-22 に確認）。Codex 側の配布も統一できない。
  - 初回の `/kiro-*` のために、名前だけの小さな入口（`.claude/commands/kiro-*.md` など）をコミットする案: 利用者が起動前の導入を選んだ。
  - 初回は使えないことを制限として受け入れる案: 大目的②に反する。

## 単純化の決定（2026-11-22）

全ブランチの spec の作業状況を調べた結果（develop の実行コード約 2,400 行に対し、`dev/codex-support` は約 7,600 行・テストを含めて約 16,000 行増）。

| spec | 状態（2026-11-22） | 判断 | 理由 |
|---|---|---|---|
| installer-core | develop に取り込み済み | 要件に戻して削る | 配置したファイルの記録と改変の検出・汎用の取り除き計画・対話の聞き取り・下流向けの汎用の契約が、配置物を写す用途に対して重い。Codex への配置が無い |
| session-install | develop に取り込み済み | 要件に戻して削り、足す | `keepTemplates`（雛形のコミット）は大目的①に反する。全ファイルの内容照合は過剰。初回の `/kiro-*` が「Unknown command」になる穴と、Codex への導入が無い |
| kiro-gate | `dev/kiro-gate` でタスク承認済み・未実装 | 要件に戻して削り、足す | roadmap と brief の終了時の検査・開始時の状態の知らせは先読みの強制と別物。手順書が無いときの停止は session-install と重複。Codex への対応が無い |
| subagent-model-policy | `dev/codex-support` で 21 タスク中 18 完了・未取り込み | **撤回**（subagent-delegation へ） | 使い捨ての合言葉の発行・コマンドの書き換え・事前確認の経路分けなど、入口の認証のためのコードが大半（関連 8 ファイル 約 1,500 行） |
| codex-delegation | 同上、28 タスク中 9 完了 | **撤回**（subagent-delegation へ） | MCP の探査・自作の Codex MCP・ジョブの記録と別プロセス制御（約 2,800 行）。最終的な実行は `codex exec` で、管理入口を通した起動の成功も未確認 |
| plugin-skill | brief のみ | **撤回** | 大目的への寄与が間接的。必要になったら改めて起こす |

- `dev/codex-support`（`c47d0df`）は消さず、取り込まずに残す。PoC で分かった事実（Codex のフックの実機確認。そのブランチの PoC の記録）は subagent-delegation の調査記録へ引き継ぐ。
- 撤回した spec の文書は `dev/codex-support` と git の履歴にある。develop からは消す。

## Scope

- **In**: 導入・更新のコマンドと小さな設定ファイル、Claude Code と Codex の両方への配置（フックの登録・運用の区画の文章・`.gitignore`）、起動前と初回の cc-sdd の固定版の導入と失敗時の停止、`/kiro-*` の手順書の先読みの強制、役割表とエージェント定義の生成・子のモデルの拒否・別ベンダの CLI を起動する入口、それぞれの前提を確かめる PoC。
- **Out**: cc-sdd 本体（スキル・雛形）の配布や改変、BRW（branch-release-workflow）の導入、skyshare 固有の仕組み、skyshare の移行手順、プラグインとしての配布、MCP の探査・自作の MCP サーバー・ジョブの管理、入口の認証（合言葉・引数の照合）、配置したファイルの改変の検出。

## Constraints

- cc-sdd に関わる成果物はこのリポジトリに置かない（cc-sdd は MIT。本リポジトリは Unlicense）。
- Node.js 22 以上、外部パッケージなし。
- Claude Code・Codex の動作に依存する前提は、設計の承認前に PoC で確かめる。PoC の内容と結果は、その spec の PoC 文書（`poc/<段階>_<通し番号>.md`）に残す（2026-11-26、利用者の判断。スクリプトはリポジトリに置かない）。
- 厳密さのためにコードを増やさない。フックは「判定できないときは通す」か「止める」かを部品ごとに決めて明記し、どちらでも短く保つ。
- 指揮役と同じモデル、指揮役より上の格のモデルでサブエージェントを起動しない。役割ごとのモデルは設定で決める。
- 2 つの提供元を使える環境では、作る役（実装・修正）は指揮役と同じ提供元の下位のモデル、レビューは別の提供元が作業単位ごとに 1 回行い、指揮役はレビューをやり直さない（レビューの重複によるトークンの浪費を避ける。2026-11-23、利用者の指示）。2 つの提供元は必須条件にしない。
- cc-sdd の版はプロジェクトごとに設定ファイルで変えられる。書式に依存する判定は、想定の書式が見つからないときに何もしない。
- Codex のフックは信頼の承認が要る。承認されていない環境では文章（AGENTS.md）で補う。

## Boundary Strategy

- **Why this split**: 導入コマンド（このリポジトリで動く）・cc-sdd の導入（起動前とセッションで動く）・手順書の強制（入力とツール起動の前で動く）・サブエージェント（子の起動の前と CLI で動く）は、動く時点と PoC が違う。目的③の 2 つ（モデルの決まりと別ベンダの利用）は同じ役割表を使うため 1 つにまとめる。
- **Shared seams to watch**:
  - 設定ファイル（`.cc-sdd-bootstrap.json`）: installer-core が作り、session-install（版・言語）と subagent-delegation（役割表）がキーを読む。キーは小さく保ち、汎用の拡張点は作らない。
  - フックの登録: Claude Code（`.claude/settings.json`）と Codex のフックの設定の両方に、installer-core が自分の印のある項目だけを書く。
  - 運用の区画: CLAUDE.md と AGENTS.md は cc-sdd の導入で標準の文書として作り直し、コミットしない。installer-core が区画の文章を配置し、session-install が導入のたびに末尾へ書き足す。中身は session-install・kiro-gate・subagent-delegation の案内と、プロジェクト独自の決まり（`.kiro/steering/`）を読む案内（2026-11-23、利用者の指示）。
  - ツール起動前のフック: kiro-gate と subagent-delegation が同じ時点で動く。
  - git の worktree での Codex のフック: Codex は worktree の中でも本体の checkout の `.codex/hooks.json` を読み、スクリプトは worktree 側のものが動く（実機検証、2026-11-24）。本体の checkout が未導入か古い版の間は、worktree の Codex でフックが動かない（kiro-gate・subagent-delegation の強制も効かず、止まらずに通る）。各 spec はこの前提で設計を見直す。このリポジトリで新しいフックを足す spec では、develop に取り込むまでの一時的な状態として扱い、自己適用の後の確認（普通の checkout の写しと、取り込み後の worktree）をタスクに置く（2026-11-24、利用者の指示）。

## Existing Spec Updates

- [x] installer-core -- 要件に戻して削る（記録・改変検出・汎用の取り除き計画・対話・汎用の契約を外す）。Codex への配置（フックの設定・運用の区画の文章）を足す。利用者の CLAUDE.md を保つ管理区画はやめる. Dependencies: none
- [x] session-install -- 要件に戻して削る（keepTemplates・全ファイルの内容照合を外す）。起動前（準備スクリプト）と手元の初回の導入、Codex 向けの導入を足す. Dependencies: installer-core
- [x] kiro-gate -- 要件に戻して先読みの強制だけに削る。Codex への対応を足す. Dependencies: session-install

## Direct Implementation Candidates

- （2026-11-26 の時点で次の 3 件。詳細は「基底ブランチ・導入コピーの同期（2026-11-26）」を参照）
- [ ] main-sync -- リモートの既定ブランチ `main` が空（LICENSE のみ）で README の `npx` 手順が失敗する。`develop` を `main` へ取り込む PR を作る（コードの変更なし）。マージは利用者の許可を得て行う
- [ ] worktree-install-guide -- worktree で `update` したときの案内（`lib/cli.mjs`）を、どこで何を実行すればよいかが分かる文面に直し、README に同じ手順を書く
- [ ] codex-readonly-notice -- 更新時の「Codex の組み込みの子では読み取り専用を適用できない」表示（`subagent-roles.mjs`）を、既知の制約と分かる文面に直す

## Specs (dependency order)

- [x] subagent-delegation（2026-11-29 に縮小。現行の姿は slim-phase2 の要件・設計。この spec の文書は過去の記録）-- 役割表、両ベンダのエージェント定義の生成、子のモデルの拒否（未指定・指揮役と同じ）、別ベンダの CLI を起動する入口と委任の手順の文章. Dependencies: installer-core
- [x] feasibility-review -- 2026-11-29 に撤去（slim-phase1）。関門・区画の文章・テストは撤去済み。spec 文書と各 spec の `feasibility.md` の削除は slim-phase1 のタスク 6.2 で行う. Dependencies: installer-core, kiro-gate
- [x] codex-hook-trust -- 導入・更新の行程で Codex のフックの信頼の承認の記録（`~/.codex/config.toml` の `trusted_hash`）を自動で書き、Claude から起動する `codex exec` の子には `--dangerously-bypass-hook-trust` を付ける（併用）。最初にハッシュの計算方法を PoC で特定する. Dependencies: installer-core, subagent-delegation
- [x] ~~work-branch-flow~~（2026-11-29 に撤去。slim-phase2）-- 設定のオプション（既定 on）で、新機能追加系の作業（kiro-discovery・spec-init/quick/batch・kiro-impl）の前に作業ブランチにいることをフックで強制し、kiro-validate-impl の後は PR を作る（文章＋終了時の停止）。brw を知らない前提で、ブランチ作成・PR 作成の操作を試みるだけにし、brw 導入済みならそのフックの拒否で brw の手順へ移る. Dependencies: installer-core, kiro-gate
- [ ] local-first-setup -- ローカルの初回入力で cc-sdd をセットアップし、上流の生成資材をすべて Git 管理から外す. Dependencies: none
- [ ] task-subagent-profiles -- 作業ごとに Claude Code と Codex の子エージェントのモデル・推論量を選べるようにする. Dependencies: local-first-setup

## 経緯

- 2026-11-18: 最初の discovery で、配置方式＋プラグインのスキル（B＋C）を選び、installer-core・session-install・kiro-gate・subagent-model-policy・codex-delegation・plugin-skill の 6 つに分けた。
- 2026-11-19〜21: installer-core・session-install を実装して develop に取り込んだ。kiro-gate はタスクまで承認した。
- 2026-11-20〜22: subagent-model-policy・codex-delegation を `dev/codex-support` で実装したが、実機の検証のたびに厳密さのための改訂が重なった。
- 2026-11-22: 単純化の discovery で、上の「単純化の決定」のとおり見直した。
- 2026-11-23: 実装中に要件の改訂（subagent-delegation 5.13・5.14）と実機での新しい事実（Codex は追加の文脈に必ず従う）が見つかり、実装が止まった。実現性を設計・タスクの段階で根拠付きで確かめるため、feasibility-review を足した（利用者の指示。cc-sdd には手を入れず外から指示する）。
- 2026-11-24: 改訂した installer-core・session-install・kiro-gate を実装し、develop に取り込んだ（#3）。worktree の中の Codex のフックの道筋を確かめた（実機検証）。
- 2026-11-25: installer-core・session-install・kiro-gate・subagent-delegation の実装が develop に入った（subagent-delegation は PR #4。worktree の Codex での確認 4.8 も OK）。残りは feasibility-review。
- 2026-11-25: Codex のフックの承認の手間を省くため、codex-hook-trust を足した（利用者の指示。承認の記録の自動書き込みと子の回避指定の併用）。
- 2026-11-25: codex-hook-trust を実装し、develop に取り込んだ（PR #6）。取り込み後の worktree と普通の checkout での確認（5.3）も PASS。Codex のクラウドセッションとプロジェクトの信頼の付与は範囲外。
- 2026-11-25: 利用者の指示で work-branch-flow を足した（作業前のブランチ作成と検証後の PR 作成の運用フロー。設定で on/off、既定 on。brw は知らない前提）。brief を書いた。
- 2026-11-26: work-branch-flow・feasibility-review を実装し、develop に取り込んだ（PR #8・#9）。取り込み後の普通の checkout と worktree での確認（5.3）も、両ツールで OK 26 / NG 0。`brw create` を重ねた Codex の構成などは未確認として結果に残した。
- [x] install-freshness -- 導入時に配布元の版（コミット）と配置物の内容の指紋を記録し、セッション開始時に配置物が古い・欠けていることを検知して更新コマンドを案内する（自動更新はしない）。Dependencies: installer-core, session-install
- 2026-11-26: install-freshness の実装（タスク 1.1〜3.1）を作業ブランチで完了し、`/kiro-validate-impl` は GO。実機の確認（npx・claude・codex）は OK 21 件、利用者への伝達は Claude Code では保証できない（要件 4.5）。
- 2026-11-29: feasibility 機能の撤去と、運用の区画の最小化（詳細は slim-phase1）。

## 基底ブランチ・導入コピーの同期（2026-11-26）

branch-release-workflow のリポジトリで `/kiro-discovery` を実行しても作業ブランチが切られず、`main` の上で仕様書が編集された。導入されていた `.agent-hooks/cc-sdd-bootstrap/` が、work-branch-flow を足す前の古いコピーだったため。引き継ぎメモの 4 件を次のように分けた（利用者の確認済み）。

| メモの項目 | 扱い | 理由 |
|---|---|---|
| 既定ブランチ `main` が空 | 直接実装 main-sync | 運用どおり `dev/*` → `develop` → `main` の PR で足りる。コードの変更が無い |
| 導入コピーが古いことを検知できない | 新しい spec install-freshness | 今回の直接の原因。導入時の記録とセッション開始時の判定という新しい境界になる |
| worktree での導入の警告 | 直接実装 worktree-install-guide | 実害は「本体の checkout を更新し忘れると worktree の Codex でフックが動かない」こと。install-freshness で古さは検知できるので、文面と README の修正で足りる |
| Codex の読み取り専用の子の表示 | 直接実装 codex-readonly-notice | 既知の制約の表示で実害は無い。失敗に見える文面だけを直す |

- 2026-11-26: 上の分け方を決めた（利用者の指示）。install-freshness は版の記録とずれの案内までで、自動更新はしない。

## 見直し: トークン消費の削減（2026-11-29）

利用者の指示: 区画の文章が冗長で、標準の CLAUDE.md・AGENTS.md と重複し言語も揃わず、入力トークンを大きく消費する。feasibility-review の強い規制は、spec の作成段階で契約の枠を使い切らせる。仕組みが大きく複雑になり、cc-sdd 本来の動きを冗長にしている。全体のアーキテクチャを見直したい。

2 段階に分ける（利用者の判断）。

- **Phase 1（即効分）**: spec `slim-phase1`。運用の区画を英語・重複排除・最小化し（フックが効かない環境向けの重複説明も削る）、feasibility 機能（関門・記録・区画の文章・テスト・spec 文書）を撤去する。
- **Phase 2（全体の見直し）**: Phase 1 の後に、別の `/kiro-discovery` で行い、spec `slim-phase2` にまとめた（2026-11-29。brief 作成済み）。利用者が捨てる候補にした部品は次の 2 つ。
  - work-branch-flow（作業ブランチの強制と検証後の PR）: 捨てる候補。
  - subagent-delegation 一式: **縮小**。cc-sdd 本来の動きに任せると子が指揮役と同じモデルになり、トークンの消費が大きい。役割表を、外部の提供元（Codex・Claude の別 CLI）が使えるときは積極的に使い、指揮役のトークンを減らす方向で見直す。
  - kiro-gate・install-freshness は今のまま残す（利用者の選択なし）。

- 2026-11-29: 上の分け方を決めた。Phase 1 の brief を書いた（`.kiro/specs/slim-phase1/brief.md`）。

## Specs（見直しで追加）

- [x] slim-phase1 -- 運用の区画の英語化・重複排除・最小化と、feasibility 機能（feasibility-review）の撤去. Dependencies: installer-core, session-install
- 2026-11-29: Phase 2 の discovery。利用者の判断: work-branch-flow は全部撤去。subagent-delegation は「固定の（静的な）エージェント定義と別提供元の入口（delegate.mjs）だけ」残し、子のモデルを拒否するフック・動的な生成・設定の上限・`--resolve-model` は撤去。外部の使い方は「調査・レビュー・デバッグを外部、実装は安い自社モデル」。codex-trust は残す（残るフックの承認にも要るため）。brief: `.kiro/specs/slim-phase2/brief.md`。

- [x] slim-phase2 -- work-branch-flow の撤去と、subagent-delegation の縮小（静的な定義・別提供元の入口だけを残す）. Dependencies: slim-phase1
- 2026-11-29: slim-phase2 の実装（タスク 1.1〜5.1）を作業ブランチで進めた。作業ブランチの関門・子のモデルの拒否・動的な定義の生成・設定 `workflow`・`subagents` を撤去し、静的な定義（Claude 用 4・Codex 用 1）と固定の入口 `delegate.mjs` に縮めた。区画は 11 行。

## ローカル運用への全面刷新（2026-12-04）

利用者は破壊的な変更を許容し、全面的な設計の見直しを選んだ。公開する仕様は、コントリビューターの初回入力から始まるセットアップと、作業による子エージェントのモデル・推論量の使い分けに絞る。Claude Code と Codex のローカル CLI を対象とする。

### 採用方針

- アプリケーションのリポジトリには、セットアップを始めるための bootstrap の設定・入口と、プロジェクト固有の仕様・運用文書を置ける。cc-sdd が生成する資材はエージェントが見つける作業ツリー内の位置に置き、Git 管理から外す。リポジトリ外への導入とリンクを組み合わせる方式は、利用者が作業ツリー内の方式を選んだため候補から外した。
- 初回入力でセットアップを始める。使用中のセッションで Kiro コマンドを発見できれば利用し、再起動が必要な場合はその手順を示す。毎回の導入、クラウドの準備、先読みの強制、フック承認の自動書き込み、配布元の最新照会、委任の強制、作業ブランチの強制は新しい製品仕様の対象外とする。
- ローカルのセットアップと、エージェントごとの作業別設定を分ける。後者は作業別のモデル・推論量と各 CLI の標準の設定を扱う。既存の別提供元 CLI の入口・実行記録・フォールバックの関門は廃止候補とする。

### 既存仕様の棚卸し

手元の `develop` の10仕様と、ローカルに保存された `origin/develop` の `1c05961` に加わった2仕様を確認した。次の表を要件と設計の照合に使い、各行の引き継ぎ先を確認してから、旧仕様と関連資料を作業ツリーから間引く。旧版の内容は Git 履歴で参照できる。

| 既存仕様 | 刷新後の扱い |
|---|---|
| installer-core | 導入の入口と Git 除外を local-first-setup へ移す。汎用の配置・更新計画と取り外し契約は廃止候補。 |
| session-install | 初回入力、固定版・言語、失敗時に再 pull して両方のインストールを最初から再試行する案内を local-first-setup へ移す。クラウドと複数段の関門は廃止候補。 |
| kiro-gate | 手順書の先読みを強制する独立機能と、その状態管理を廃止候補にする。 |
| subagent-delegation | 作業別のモデル・推論量を task-subagent-profiles へ移す。旧役割表、拒否、別提供元の呼び出し契約と独立レビューの重複管理を廃止候補にする。 |
| codex-hook-trust | 初回に必要な標準の信頼・承認手順だけを local-first-setup へ移す。承認の自動書き込みと省略指定を廃止候補にする。 |
| install-freshness | 指定した版・言語でセットアップ済みか確認することを local-first-setup へ移す。配布元照会と配置物の指紋照合を廃止候補にする。 |
| poc-records | 外部の実動作に依存する前提の確認記録は開発手順として残す。旧実現性の関門に結び付いた製品仕様、専用出力とテストは廃止候補。 |
| visible-stop | セットアップ失敗が利用者に伝わり再試行できることを local-first-setup へ移す。汎用の停止表示とクラウド画面の仕様は廃止候補。 |
| slim-phase1 | 短い案内と実現性の関門の撤去を踏まえ、移行済みの仕様文書を整理対象にする。 |
| slim-phase2 | 静的な定義を候補として task-subagent-profiles で再評価する。廃止済みの強制と互換層の仕様を整理対象にする。 |
| slim-phase3 | アンインストール廃止を踏まえ、利用者の文書を保存する条件を local-first-setup へ移す。運用文書の目印や全文一致を含む旧契約は整理対象。 |
| delegate-enforcement | 委任の強制、起動・再開の拒否、結果記録は廃止候補。利用者の作業別選択を task-subagent-profiles で検証する。 |

### テストの整理

先行コミットのテストファイルは29件。各テストを新要件との対応で点検する。自動テストでは、新しいチェックアウトでの初回セットアップ、生成資材の Git 除外、プロジェクト固有ファイルの保全、失敗時の再試行案内、作業別設定の反映を確認する。CLI 固有の初回入力と、実際の子のモデル・推論量は対応する CLI の実機で確認する。廃止機能の契約、内部の分割だけを確かめるテスト、同じ外部動作を繰り返すテストを削除候補にする。
