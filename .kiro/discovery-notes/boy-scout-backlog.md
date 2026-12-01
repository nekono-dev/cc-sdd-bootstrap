# 積み残し（ボーイスカウトルールで、このセッションの作業完了後に対応する）

- 作成日: 2026-12-01
- 起点: slim-phase3 の実装完了（最終検証 GO）時点の「残っていること・気づいた点」。利用者の指示で、忘れないように残す。
- 運用: 作業完了後に 1 件ずつ対応し、対応したら `[x]` にして日付を添える。別件として扱う大きさなら spec にする。

## このリポジトリ（cc-sdd-bootstrap）

- [ ] **README に、コードに無い旧い記述が残っている**: `--force`・`--keep-templates`・`--codex`・`--model` のオプションと、それを前提にした説明（設定の聞き取りなど）。現行の `parseArgs` は `init`・`update`・`help` だけを受け付ける。README を現行のコードに合わせて書き直す（slim-phase3 の範囲外で未対応）。
- [ ] **`formatSuccess` の使われない引数**: `lib/cli.mjs` の `formatSuccess(operation, plan, trust)` は `operation` を使わなくなった。署名と呼び出し側・テストを整理する。
- [ ] **読み取り失敗時の分岐を固定するテストが無い**: 導入のフックで「文書が読めない → 区画は現行でない（入れ直す）」「配置物の区画の文章が読めない → 現行とみなす」の分岐を、統合テストで固定する（Codex のレビューの軽微な指摘）。
- [ ] **セッション開始の案内の文**: 区画が古いときの `install` が「cc-sdd はまだ揃っていません」と出る。理由を出し分けるかを判断する（意味は合っているので、必須ではない）。
- [ ] **`.cc-sdd-bootstrap.json` の旧キー案内（`OBSOLETE_CONFIG_KEYS`）**: 古いキーが残る導入先が無くなったら、案内ごと外すかを判断する。

## 取り込み後・利用者の操作が要るもの

- [ ] **本体の checkout（`develop`）は旧い形のまま**: 作業ブランチ `dev/slim-phase3-delegate-enforcement` を取り込んだ後、最初の入力で cc-sdd が入れ直される（通信が必要で、少し時間がかかる）。取り込み後に CLAUDE.md・AGENTS.md の目印が消えたことを確認する。
- [ ] **Codex の `/hooks` での信頼の承認**: 本体の checkout で `update` を実行したあと、Codex で承認する（Codex 側の BRW のフックは外してある）。
- [ ] **PR**: 作業ブランチの PR は利用者が作る（delegate-enforcement も同じブランチで進める予定。まとめて 1 つの PR にするか、分けるかを決める）。

## BRW（branch-release-workflow）側の対応待ち

- [ ] **Codex のスキル・`brw` コマンド・フックがリポジトリの外（ホーム配下）に染み出す問題**: BRW 側で対応中（引き継ぎ: `.kiro/discovery-notes/brw-repo-contained-discovery.md`）。対応後に、次を片付ける。
  - `~/.agents/skills/branch-release-workflow`（リンク）、`~/.local/bin/brw`（Codex 用の clone を指すように書き換え済み）、`~/.local/share/branch-release-workflow`（clone）を整理する。
  - `.codex/hooks.json` の BRW のフック登録を、BRW の新しい方式で入れ直す。
  - 本体側 clone の `.kiro/discovery-notes/repo-contained-codex-and-brw.md`（未コミット・未 push）は、BRW 側へ渡すか、渡し済みなら消す。
- [ ] **`~/.local/bin/brw` が PATH に無い**: このセッションのシェルでは `brw` が見つからない。BRW 側の対応で解消するか確認する。

## 作業の進め方で気づいたこと

- [x] **サブエージェントが許可されていないセッション間メッセージを送ろうとした**（2026-12-01 対応: delegate-enforcement の実装担当への指示に「他のセッションへメッセージを送らない」を入れる運用にした）（文書更新の実装担当。拒否され、作業への影響は無かった）。実装担当への指示に「他のセッションへメッセージを送らない」を足すかを検討する。
- [x] **作業単位の分け方**（2026-12-01 対応: delegate-enforcement の tasks.md で、単独で通る順序にした）: slim-phase3 の 1.1〜1.3・2.1〜2.3 は、単独だとテストが通らないためまとめてコミットした。タスク分解の段階で、各タスクが単独で通る順序にできていたかを、次の spec の tasks 生成で見直す。

## 追記（2026-12-01、delegate-enforcement の設計時）

- [ ] **PoC の義務づけが steering に残っている**: 利用者は「今の cc-sdd-bootstrap では必須にしていない」認識だが、次の記述が現行のままで、設計・tasks 生成のたびに PoC の実施を促す。義務づけを解除するか（解除するなら steering・`poc-records` の spec・PoC 文書の書式の扱いも決める）、残すかを決める。
  - `.kiro/steering/project-rules.md` 10 行目: 設計の承認前に、実際の CLI を動かす PoC で確かめる。
  - `.kiro/steering/tech.md`「テスト」の節: Claude Code の動作に依存する前提は PoC で確かめ、PoC 文書に残す。
  - `.kiro/steering/roadmap.md` の Constraints（47 行目）: 設計の承認前に PoC で確かめる。
  - `.kiro/steering/structure.md`「PoC 文書」の節（書式）と、`.kiro/specs/poc-records/`（`tasks-generated` のまま未実装）。
  - 今回（delegate-enforcement）は、PoC を必須の関門にはせず、実装段階の確認（`poc/impl_01.md`）として軽く扱う。
- [x] **起動後の再開（`SendMessage`）で、委任の関門を迂回できる**: delegate-enforcement の関門は `Agent` ツールの新規の起動だけを止める。成功の記録の後でも、以前に起動した調査・レビュー・デバッグの担当を再開して使い続けられる。`SendMessage` の宛先から定義名を引けるかの調査が要る。（2026-12-01 delegate-enforcement 要件 8 として実装した）
- [x] **起動後の再開（`SendMessage`）の取り締まり**（2026-12-01 実機で確認済み: **技術的に可能**。`.kiro/specs/delegate-enforcement/poc/impl_01.md`）: `Agent` の `PostToolUse` の `tool_response` に `agentId`・`agentType` があり、`SendMessage` の `PreToolUse` の `tool_input.to` が `agentId`。「`agentId` → 役割」を記録し、`SendMessage` に同じ判定を適用できる（フック登録 2 件・記録に対応を足す見込み）。実際に再開は止まらず動く（迂回は実在する）。やるかは利用者の判断（選択肢 B）。未確認: `run_in_background` の子の応答の形。（2026-12-01 delegate-enforcement 要件 8 として実装した）
- [ ] **委任の関門の入口の試験の強化**（delegate-enforcement 2.2 のレビューの軽微な指摘）: `test/delegate-gate.test.mjs` で、対象外の引数のとき標準入力を読み切ることを、入力を分割して送って確かめる（EOF 前には終了しない）。`assertAllowed` で標準エラーが空であることも確かめる。

