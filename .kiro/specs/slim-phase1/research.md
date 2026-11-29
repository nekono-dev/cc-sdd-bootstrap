# 調査記録: slim-phase1

## 要点（Light Discovery・既存の拡張）
- 区画は `catalog.agentSections` → `plan.mjs` の `renderAgentSection` → `agent-section-<tool>.md` → CLAUDE.md・AGENTS.md の目印の間、の流れで生成される。
- `mergeHooks`（`lib/hooks-merge.mjs`）は印（`/.agent-hooks/cc-sdd-bootstrap/`）のある項目をすべて外して書き直す。配置ディレクトリでカタログに無いファイルは `computePlan` が削除する。よって feasibility の撤去は、カタログから外すだけで導入済みの導入先へ反映される（新しい取り除き処理は不要）。
- 目印の開始行は `startsWith` で照合されるため、文面（日本語の括弧書き）を変えると導入済みの導入先で古い区画を見失う。文面は変えない（英語化の対象外）。
- `stop-notice-rules.mjs` は `install-cc-sdd.mjs` も使うため残す。

## 設計判断
- 区画の節を 3 つ（intro・kiro-skills・subagent-delegation）にまとめ、work-branch-flow・session-install・feasibility-review の節は削る。フックの拒否・案内の文面が伝える内容を区画で繰り返さない。
- 行数の上限 40 行は、現状の約 130 行の約 1/3 を目安に置いた値（目印の行と空行を除く）。
- 役割表の見直し（外部の提供元を積極的に使う）は Phase 2。この spec では内容を変えず、英語で圧縮するだけ。

## 確認済み（タスク 1.1、2026-11-29）
- フックの出力が、区画から削る案内を伝えていることを確かめた: 導入の停止の案内（`install-rules.mjs` の再試行コマンド）、作業ブランチの拒否（`work-branch-gate`）、検証後の PR の案内（`work-branch-gate-rules.mjs`、`/kiro-validate-impl` の入力で出る）。
- 区画に 1 行だけ残す項目: 無し。

---

# 実装ギャップ分析（`/kiro-validate-gap`、2026-11-29）

## 結論
設計の前提は実コードと合っている。新しい取り除き処理は要らず、カタログの変更だけで足りる（実装の規模は小〜中）。

## 設計の前提の確認（コードで確かめた）
| 前提 | 結果 | 根拠 |
|---|---|---|
| カタログから外せばフック登録が外れる | OK | `mergeHooks` が印のある項目を全て外してから、カタログの内容を書き直す（`lib/hooks-merge.mjs`） |
| 配置ディレクトリの古いファイルが消える | OK | `computePlan` が、カタログ・区画ファイル・記録に無いファイルを削除する（`lib/plan.mjs`） |
| 区画から削る案内を、フックの出力が伝えている | OK（タスク 1.1 の「残す項目」は無しの見込み） | 導入の停止の案内に再試行のコマンドがある（`install-rules.mjs`）。検証後の PR の案内は `/kiro-validate-impl` の入力で追加の文脈として出る（`work-branch-gate-rules.mjs`）。作業ブランチの拒否の文面もフックが出す |
| 目印の開始行は変えられない | 確認 | 照合は先頭一致（`lib/blocks.mjs`）。同じ文字列が配置物 `install-rules.mjs` の `SECTION_BEGIN_MARKER` にもあり、テストが両者の一致を確かめている |

## 見つかった追加の注意点（設計・タスクに影響するもの）
1. **導入先の区画は自動で書き直される**: セッション開始・最初の入力のフックが、文書の区画と配置物の区画を比べて違えば区画だけを書き直す（`install-cc-sdd.mjs`）。更新コマンドを実行しなくても、配置物が新しくなれば区画は追従する。
2. **導入の記録の指紋が変わる**: 区画と配置物の変更で `install-record.json` の指紋が変わるので、他の導入先では鮮度の検知が「更新を促す」案内を出す。これは想定どおりの動き。
3. **Codex の承認の記録**: Codex のフック設定から feasibility の項目が消えるので、承認の記録（ハッシュ）が変わる。更新コマンドが承認の記録を書き直す（`applyCodexTrust`）はずだが、自己適用（タスク 6.1）で、承認が効いたまま残ることを確かめる。
4. **テストの影響範囲**: 区画・feasibility に触れるテストは `catalog.test`・`cli.test`・`install-rules.test`・`install-cc-sdd.test`・`plan.test`・`plan-record.test`・`blocks.test`・`cli.e2e.test`。設計が挙げた 2 ファイルのほか、区画の本文の文言に依存する確認が他に無いかを、タスク 2.1 で全体を実行して洗い出す。
5. **スキルの対応表**: `/kiro-*` の入力はフックが手順書の先読みを強制するが、スラッシュ無しの依頼（「次にやることは？」など）は区画の対応表だけが頼り。設計どおり 1 行に圧縮して残す。

## 要否の判断が要る点
- なし（要件・設計の修正は不要）。
