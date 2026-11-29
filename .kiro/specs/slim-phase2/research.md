# 調査記録: slim-phase2

## 要点（Light Discovery・既存の縮小）
- フック登録の取り外し・配置物の削除・旧い定義の削除は、既存の仕組み（`mergeHooks`・`computePlan` の配置ディレクトリの削除・`generated` の `owns`）が行う。新しい取り除きの処理は要らない。
- `validateConfig` は項目定義のあるキーだけを検査し、`fillDefaults` は欠けた既知のキーだけを補う。`workflow`・`subagents` の項目定義を外せば、古いキーは検査も補完も書き換えもされない（不正な値が残っていても失敗しない）。足すのは案内の通知だけ。
- `delegate.mjs` の大半は、`subagent-roles.mjs` の動的な解決（役割表・格・上限・推論量・設定の検証）に依存している。固定の対応表にすれば、この依存と設定の読み込みが要らなくなる。`codex-trust.mjs` の `readTrustSetting`・`bypassFlagSupported` だけは引き続き使う。
- `stop-notice-rules.mjs` は `install-cc-sdd.mjs` が使うので残す。

## 設計判断
- 静的な定義は、既存の命名の一部（4 つ＋Codex 1 つ）を使う。導入先の残りの旧い定義 8 つは自動で消える。推論量は既存の既定（格 1 は high、格 2 は medium）を固定にする。
- 固定の対応: 調査は格 1（`luna`・`haiku`）、レビュー・デバッグは格 2（`terra`・`sonnet`）。指揮役のモデルには依らない。指揮役より上の格の子になる危険（Haiku・Luna の指揮役）は、格が低い指揮役ほど子と同格になる点で、`--resolve-model` の「指揮役自身が行う」判定を失う。これは要件のとおり（モデルの検査を撤去する）許容する。
- subagent-delegation の spec 文書は過去の記録として残し、roadmap に縮小の注記を足す。work-branch-flow の spec 文書は feasibility-review と同じく削除する。
- 新しい PoC は作らない: 起動の引数列は現行の `buildCliCommand` と同じで、既存の PoC・実機検証で確かめ済み。

## 確認済み（2026-11-29）
- この環境の `codex debug models` で、`-luna`・`-terra` で終わり `visibility` が `list` のモデルが選べることを確かめた: terra は `gpt-6.1-terra`（priority 3）、luna は `gpt-6-luna`（priority 8）。設計の選択規則（priority が最小）でこの 2 つが選ばれる。

---

# 実装ギャップ分析（`/kiro-validate-gap`、2026-11-29）

## 結論
設計の前提は実コードと合っている。撤去は、カタログと設定の変更で足りる。タスクの範囲に、設計が挙げなかった既存テストの更新が 3 件加わる（小さい）。

## 確かめた前提
| 前提 | 結果 | 根拠 |
|---|---|---|
| 撤去対象を読み込む本体のコードは、カタログ・設定のつなぎ・入口だけ | OK | 参照は `lib/catalog.mjs`・`lib/config-schema.mjs`・`delegate.mjs`・`package.json` に限られる（`subagent-roles.mjs` 自身と撤去対象の自己参照を除く）。タスク 1.2・2.1・3.1 が全て覆う |
| `stop-notice-rules.mjs` は作業ブランチ・子のモデルに依存しない | OK | ブランチ・サブエージェントの語が無い。導入のフックが使うので残す |
| `delegate.mjs` を呼ぶのは区画の文章だけ | OK | `lib/catalog.mjs` の文章（57 行）のみ。入口の引数を変えても、他のコードには波及しない |
| 旧い定義の削除と静的な定義への切り替え | OK | `generated` の `owns` の仕組み。静的な `render` は `notices` を返さないので、既存の「組み込みの子では読み取り専用を適用できない」の表示は出なくなる |

## 見つかった追加の影響（タスクに反映）
1. `test/package.test.mjs`（106 行付近）: 配布物の中に `subagent-roles.mjs` が展開されることを確かめている。撤去に合わせて外す（3.1）。
2. `test/config-schema.test.mjs`（5・62・64 行）: `subagentsField` を読み込み、項目の一覧の末尾に置く確認。項目の一覧が基本の項目だけになるので書き直す（1.2）。
3. `test/cli.e2e.test.mjs`（199・217 行）: Claude の定義が 12 個という期待。静的な定義では 4 つになるので直す（3.1。4.1 の更新の確認と合わせる）。
4. `test/fixtures/codex-hooks-sample.json`: Codex の承認の記録のテストが入力に使う見本で、中に撤去するスクリプト名のコマンドが含まれる。見本のデータであり、スクリプトの存在には依存しないので、変更しない。
5. 導入の記録の指紋は、配置物の削除・区画の変更で変わる（鮮度の検知は更新を促す。想定どおり）。

## 判断が要る点
- なし（要件・設計の修正は不要）。
