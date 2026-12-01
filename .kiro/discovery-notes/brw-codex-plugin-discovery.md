# BRW の Codex 利用と Claude プラグイン更新の追従：discovery 引き継ぎ

- 作成日: 2026-11-28
- 依頼先: branch-release-workflow（BRW）リポジトリの担当者・エージェント
- 入力: この文書を BRW 側の `$kiro-discovery` に渡し、既存仕様との関係、対応範囲、実現方式を検討する。
- 起点: cc-sdd-bootstrap の `origin/develop` コミット `455c36bfbaef619f6919e84f73bbf5e3e273c32a` に基づく調査。`dev/codex-support` は調査対象外。

## 目的と困りごと

Claude Code では BRW を Claude プラグインとして利用するプロジェクトで、Codex を指揮役にした場合も、スキル・`brw` コマンド・フックを利用できるようにしたい。プラグインの更新やキャッシュの入れ替えによって、実行ファイルやフックが古い版を参照したままになり、ブランチ作成や既存の保護が機能しなくなる事態を避けたい。

利用者の希望は、プロジェクトに BRW の資材をコミットせず、Claude プラグイン形式で取得する運用に対応すること。毎回の取得が実際にどの機構・タイミングで保証されるかは未確認であり、実現方法やオフライン時の動作も BRW 側で検討する。

## 今回観測した事実

- cc-sdd-bootstrap で作業ブランチを作ろうとしたところ、BRW フックが通常の `git switch -c` を拒否し、`brw create` を案内した。
- PATH 上の `~/.local/bin/brw` は Claude プラグインキャッシュの `branch-release-workflow/1.0.0/scripts/brw.mjs` を固定参照していたが、そのファイルは存在せず `MODULE_NOT_FOUND` で起動しなかった。
- Claude のプラグイン登録では同プロジェクトの BRW は `1.3.0`、一方、親 checkout の `.codex/hooks.json` にある BRW の登録はキャッシュ内の `1.2.0/scripts/agent-hooks.mjs` を参照していた。1.2.0 の実体は調査時点で存在した。どの操作が各登録を作り、いつ古くなったかは未確認。
- 暫定対処として、存在する 1.3.0 の `scripts/brw.mjs` を直接実行し、`brw create codex-parity-discovery` で worktree を作成できた。これは通常の `brw` の修復ではない。最初の試行は sandbox による `.git` の読み取り専用制限で失敗し、許可された再実行で成功した。
- BRW 1.3.0 の `references/setup.md` は、Codex 向けに別の安定した Git clone と `scripts/install-codex.mjs --repo` を案内している。Claude プラグインのキャッシュ更新への自動追従は同手順では規定されていない。BRW の登録処理には既知形式の旧フックを新しいパスに置き換える処理があるが、プラグイン更新時に自動実行されることは確認していない。

## BRW 側で検討してほしいこと

- Claude プラグインの取得物を Codex のスキル・コマンド・フックから利用する方法。既存の clone 方式との共存や移行も含め、どの責務を BRW が持つかを決める。
- 版の選び方。プラグイン登録はプロジェクトごとに異なる版を持ち得るため、単純な最大版の選択が正しいとは限らない。登録情報・キャッシュ形式が外部から参照できる安定した契約かも確認する。
- 初回取得、キャッシュ欠落、旧版削除、更新途中、通信不可の際の振る舞いと、エージェントや利用者が実行可能な復旧手順。
- コマンド・スキル・フックの参照先がずれる場合の検出と通知。他のフック設定の保持、更新後の Codex の信頼承認・再読み込み、信頼できない場合の扱い。
- 親 checkout と linked worktree、複数プロジェクト、読み取り専用環境・クラウド環境、競合やシンボリックリンクを含む配置での動作。BRW 1.3.0 の資料は Codex 0.167 で親のフック設定の読み込みを確認したと記載するが、現行環境での一般化は未検証。
- Claude Code と Codex の実機で、初回利用、版変更、旧版消失、フック発火、`brw create` と worktree の一連の操作を確認する方法。外部の動作に依存する前提は、BRW 側の規則に従い一次資料または PoC で確認する。

## 境界と関連情報

- BRW 固有の取得・起動・登録・更新は BRW 側で検討する。cc-sdd-bootstrap に BRW 固有の仕組みを加える方針は選択していない。
- cc-sdd-bootstrap は Claude・Codex 両方への cc-sdd スキル導入と主要ゲートを実装している。Codex の組み込みの子では読み取り専用を適用できず、CLI 委任で補う設計。フックの信頼や実行環境の制限によって機械的な強制が効かない場合がある。
- cc-sdd-bootstrap 側の関連仕様は `installer-core`、`session-install`、`kiro-gate`、`subagent-delegation`、`codex-hook-trust`、`work-branch-flow`。`work-branch-flow` は BRW を直接管理せず、別の仕組みの拒否時はその案内に従う方針。
- このメモは課題の引き継ぎであり、BRW の設計・要件の承認や修正完了を意味しない。実機による更新追従や信頼の連動は未検証。
