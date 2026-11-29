# Design Document

## Overview
**Purpose**: ブランチ・PR の強制（work-branch-flow）を撤去し、サブエージェントの仕組み（subagent-delegation）を、静的なエージェント定義と別の提供元の入口だけに縮める。cc-sdd 本来の動きを保ち、仕組みとトークンの消費を減らす。
**Users**: cc-sdd-bootstrap を導入した各リポジトリの利用者と、その指揮役のエージェント。
**Impact**: 配置物のスクリプトが 4 つ減り（work-branch-gate 2・subagent-check・subagent-roles）、`delegate.mjs` が大きく縮む。設定の項目は `ccSdd`・`codex.trustHooks` だけになる。区画は 22 行から 20 行以下になる。

### Goals
- 作業ブランチの関門と子のモデルの拒否を無くし、残るのは導入・手順書の先読み・鮮度の検知・Codex の承認の記録だけにする（要件 1・2・8）。
- 子のエージェントは、役割ごとの固定の定義（安いモデル）だけにする（要件 3）。
- 別の提供元の入口は、役割と提供元の対応を固定にして小さくする（要件 4）。
- 区画のサブエージェントの案内を 8 行以下にする（要件 5）。

### Non-Goals
- ブランチ・PR の運用の代替機能、フックの判定の変更（kiro-gate・導入・鮮度・codex-trust）、PoC 文書の書式、他の spec の過去の文書の書き換え。

## Boundary Commitments

### This Spec Owns
- 撤去する仕組み（work-branch-gate 一式、subagent-check、subagent-roles の動的な解決と生成、設定 `subagents`・`workflow.*`）と、その導入先への反映。
- 静的なエージェント定義の内容と配置（`lib/agent-definitions.mjs`）。
- 簡素化した `delegate.mjs` の引数・対応表・起動。
- 区画のサブエージェントの節の本文。

### Out of Boundary
- `install-cc-sdd.mjs`・`kiro-gate*`・`freshness*`・`codex-trust*`・`stop-notice-rules.mjs` の挙動と文面。
- `AGENT_SECTION_MARKERS`、区画の他の節（`bootstrap-intro`・`kiro-skills`）の本文。
- 導入の計画の処理（`lib/plan.mjs` の計算・`hooks-merge.mjs`）の仕様。通知を 1 種類足すだけで、他は変えない。

### Allowed Dependencies
- 既存の導入の仕組み（`generated` の `owns` による古い定義の削除、`mergeHooks` の印のある項目の置き換え、配置ディレクトリの古いファイルの削除）をそのまま使う。
- `codex-trust.mjs` の `readTrustSetting`・`bypassFlagSupported`（入口が承認の省略を付けるため）。

### Revalidation Triggers
- `codex-trust` の公開関数（`readTrustSetting`・`bypassFlagSupported`）の変更（入口が読む）。
- フックの登録の変更（Codex の承認の記録の件数が変わる）。
- 静的な定義の名前（`cc-sdd-<役割>-<系統>`・`cc_sdd_implement`）を変えるとき（区画の案内と導入先の古い定義の削除に影響する）。

## Architecture

### Existing Architecture Analysis
- フック登録は `mergeHooks` が「印のある項目をすべて外して書き直す」ので、カタログから外せば導入済みの導入先でも外れる。配置ディレクトリでカタログに無いファイルは `computePlan` が削除する。
- エージェント定義は `catalog.generated` の `owns` パターン（`.claude/agents/cc-sdd-*.md`・`.codex/agents/cc_sdd_*.toml`）の中で、`render` が返さなかった既存ファイルを削除する。静的な定義にしても、旧い 8 つの定義は自動で消える。
- `validateConfig` は項目定義にあるキーだけを検査する。`workflow`・`subagents` の項目定義を外せば、導入先に古いキーが残っていても検査も補完もされず、書き換えられない（要件 6.2・6.3 の「失敗しない・書き換えない」は既存の仕組みで満たされる）。足すのは「残っています」という案内だけ。
- `delegate.mjs` の大半（役割表の解決・格の検査・上限・推論量の表・設定の読み込み）は、`subagent-roles.mjs` の動的な解決に依存している。固定の対応にすればこの依存が無くなる。

### Architecture Pattern & Boundary Map
```mermaid
flowchart LR
  Cat[catalog.mjs hooks files generated sections] --> Plan[plan.mjs]
  Def[lib/agent-definitions.mjs 静的な定義] --> Cat
  Plan --> Hooks[settings.json hooks.json]
  Plan --> Agents[.claude/agents .codex/agents]
  Plan --> Del[古い配置物と定義を削除]
  Plan --> Notice[古い設定キーの案内]
  Deleg[delegate.mjs 固定の対応表] --> Trust[codex-trust.mjs 読み取りのみ]
```

### Technology Stack
| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| CLI / 配置物 | Node.js 22・ESM（`.mjs`） | 既存のまま | 外部パッケージなし |
| テスト | `node --test` | 既存のテストの更新と削除 | |

## File Structure Plan

### New Files
- `lib/agent-definitions.mjs` — 静的なエージェント定義（Claude 用 4・Codex 用 1）の内容を返す関数 `renderDefinitions()`。設定・指揮役のモデルを引数に取らない。配置物ではなく導入コマンドの部品（`catalog.generated` から呼ぶ）。

### Modified Files
- `lib/catalog.mjs` — `hooks` から `work-branch-gate.mjs`（6 件）・`subagent-check.mjs`（2 件）を外す。`files` から `work-branch-gate.mjs`・`work-branch-gate-rules.mjs`・`subagent-check.mjs`・`subagent-roles.mjs` を外す（`delegate.mjs`・`codex-trust*`・`stop-notice-rules.mjs` は残す）。`generated` の `render` を静的な定義にする。`subagent-delegation` の節の本文を 8 行以下にする。
- `.agent-hooks/cc-sdd-bootstrap/delegate.mjs` — 固定の対応表で書き直す（下の「入口」）。`buildCliCommand` は小さくこのファイルに移す。
- `.agent-hooks/cc-sdd-bootstrap/config-schema.mjs` — `workflow.*` の 3 項目と `baseBranchesProblem` を外す。
- `lib/config-schema.mjs` — `subagentsField` のつなぎを外す（基本の項目の公開だけにする）。古いキーの一覧 `OBSOLETE_CONFIG_KEYS = ["workflow", "subagents"]` を持つ。
- `lib/plan.mjs` — 設定に `OBSOLETE_CONFIG_KEYS` のキーが残っているとき、`notices` に `{ code: "OBSOLETE_CONFIG_KEYS", keys }` を足す（設定の値は変えない）。
- `lib/cli.mjs` — 上の通知を「不要になった設定のキーが残っています: …。値は使われません。不要なら削除してください」と表示する。
- `package.json` — `files` から外したスクリプトを外す。
- `.claude/settings.json`・`.codex/hooks.json`・`.claude/agents/`・`.codex/agents/`・`.agent-hooks/cc-sdd-bootstrap/agent-section-*.md`・`install-record.json` — このリポジトリへの `update` の適用で再生成する（手で編集しない）。
- テスト: `test/catalog.test.mjs`・`test/config-schema.test.mjs`・`test/config.test.mjs`・`test/plan.test.mjs`・`test/cli.test.mjs`・`test/cli.e2e.test.mjs`・`test/delegate.test.mjs`（書き直し）、新しい `test/agent-definitions.test.mjs`。
- steering: `tech.md`（フックの構成・主要な技術判断から、作業ブランチの関門と子のモデルの拒否を外す）・`roadmap.md`（経緯と、subagent-delegation が縮小された注記）・`structure.md`（必要な箇所のみ）。`README.md` を確かめて直す。

### Deleted Files
- `.agent-hooks/cc-sdd-bootstrap/work-branch-gate.mjs`・`work-branch-gate-rules.mjs`・`subagent-check.mjs`・`subagent-roles.mjs`
- `test/work-branch-gate.test.mjs`・`work-branch-gate-rules.test.mjs`・`subagent-check.test.mjs`・`subagent-roles.test.mjs`
- `.kiro/specs/work-branch-flow/` 一式（`feasibility-review` の撤去と同じ扱い）。`subagent-delegation` の spec 文書は、過去の記録として残す（他の spec の過去の文書は書き換えない）。
- 更新で自動に消えるもの: 導入先の旧い 8 つのエージェント定義と、撤去した配置物。

## 静的なエージェント定義（要件 3）
`renderDefinitions()` は固定の内容を返す。名前は既存の命名（`cc-sdd-<役割>-<系統>`）を使い、導入先の既存の定義の一部がそのまま上書き更新になる。

| 提供元 | 定義（ファイル） | モデル | 推論量 | 権限 |
|---|---|---|---|---|
| Claude Code | `.claude/agents/cc-sdd-implement-haiku.md` | `haiku`（格 1） | high | 編集・テスト可 |
| Claude Code | `.claude/agents/cc-sdd-investigate-haiku.md` | `haiku`（格 1） | high | 読み取り専用（`tools: Read, Grep, Glob`） |
| Claude Code | `.claude/agents/cc-sdd-review-sonnet.md` | `sonnet`（格 2） | medium | 読み取り専用 |
| Claude Code | `.claude/agents/cc-sdd-debug-sonnet.md` | `sonnet`（格 2） | medium | 読み取り専用 |
| Codex | `.codex/agents/cc_sdd_implement.toml` | 起動時に指定（定義には書かない） | 起動時に指定 | 編集・テスト可 |

推論量は、これまでの既定（格 1 は high、格 2 は medium）を固定にしたもの。Codex の組み込みの子は読み取り専用にできないので、Codex 用の定義は実装だけ。説明文と指示は短い日本語の固定文にする。

## 入口 `delegate.mjs`（要件 4）
- 引数: `--from claude|codex`・`--role investigate|review|debug`・`--instructions <file>`。他の引数（`--orchestrator-model`・`--resolve-model`・`--to`・`--effort`・`--model`）は無い。不明な引数・`--role implement` は理由を示して終了する（実装は同じ提供元の静的な定義を使う、と案内する）。
- 固定の対応表（別の提供元・格・推論量）:

| `--from` | 委任先 | 調査 | レビュー・デバッグ |
|---|---|---|---|
| claude | `codex exec`（読み取り専用の sandbox） | 系統 `luna`・high | 系統 `terra`・medium |
| codex | `claude -p`（`--tools Read,Grep,Glob`） | `haiku`・high | `sonnet`・medium |

- Codex のモデル名は、`codex debug models` の一覧から、`-luna`・`-terra` で終わり `visibility` が `list` のうち `priority` が最小のものを選ぶ（既存の解決と同じ規則を小さく持つ）。一覧が取れない・該当が無いときは、理由を示して終了し、同じ提供元の静的な定義を使うよう案内する。Claude の委任先は別名（`haiku`・`sonnet`）をそのまま渡す。
- 起動: `codex` は `-a never exec [--dangerously-bypass-hook-trust] --sandbox read-only --model <名前> --config model_reasoning_effort="<値>" --cd <root> -`、`claude` は `-p --model <別名> --effort <値> --tools Read,Grep,Glob`。指示のファイルは標準入力にする。`--dangerously-bypass-hook-trust` は `readTrustSetting(root)` が true で `bypassFlagSupported()` が true のときだけ付ける（false なら理由を示して終了。現状の挙動を保つ）。Claude の子には `CLAUDE_CODE_EFFORT_LEVEL` などを渡さない（現状どおり）。
- CLI が起動できないときは、理由を示して終了コード 2 で終え、同じ提供元の静的な定義を使うよう案内する。

## 区画のサブエージェントの節（要件 5）
空行を除き 8 行以下（Claude 用の例。Codex は起動の行だけ違う）。
1. 見出し: サブエージェントはトークン削減のために使う。起動するときは cc-sdd の定義（下記）を必ず指定する。
2. 実装・修正: Claude は `cc-sdd-implement-haiku`（`subagent_type`）、Codex は `cc_sdd_implement`（`agent_type`、`fork_turns` は `none`）を起動する。
3. 調査・レビュー・デバッグ: 別の提供元が使えるときは積極的に使う。`node .agent-hooks/cc-sdd-bootstrap/delegate.mjs --from <claude|codex> --role <investigate|review|debug> --instructions <file>`。
4. 別の提供元が使えないとき: Claude は `cc-sdd-investigate-haiku`・`cc-sdd-review-sonnet`・`cc-sdd-debug-sonnet` を使い、Codex は指揮役が自分で行う。
5. 指示のファイルは `~/.cache/cc-sdd-bootstrap-scratch/` に置く。書き込む子は 1 つずつ。
6. 子は CLAUDE.md・AGENTS.md を読むとは限らない。範囲・禁止・成果物の形式を指示に書く。

節の合計に合わせて、区画全体は 20 行以下（`bootstrap-intro` と `kiro-skills` は現状のまま）。両ツールの本文は、スキルの呼び方・置き場・起動の行（2・4）以外は同一にする。

## System Flows
更新コマンド（導入先で `update`）: (1) カタログから外したフックの登録が `mergeHooks` で外れる。(2) 配置ディレクトリの外した配置物が削除される。(3) `owns` の中で静的な定義が返さなかった旧い 8 つの定義が削除され、残る 5 つは上書きされる。(4) 区画の文章が新しくなる（文書への反映は次の入力でフックが行う）。(5) 設定に `workflow`・`subagents` のキーが残っていれば、案内が表示される（書き換えない）。(6) Codex の承認の記録が、残るフックの構成に合わせて最新になる（既存の `codex-trust`）。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1–1.5 | ブランチの関門の撤去 | `catalog.hooks`・`files`、削除ファイル、config-schema | — | 更新 (1)(2) |
| 2.1–2.2 | 子のモデル拒否の撤去 | `catalog.hooks`・`files` | — | 更新 (1)(2) |
| 3.1–3.7 | 静的な定義 | `lib/agent-definitions.mjs`、`catalog.generated` | `renderDefinitions()` | 更新 (3) |
| 4.1–4.6 | 入口の簡素化 | `delegate.mjs` | 引数・固定の対応表 | — |
| 5.1–5.5 | 区画の案内 | `catalog.agentSections` | — | 更新 (4) |
| 6.1–6.3 | 設定の互換 | `config-schema`、`plan.mjs`、`cli.mjs` | `OBSOLETE_CONFIG_KEYS` | 更新 (5) |
| 7.1–7.6 | 導入済みへの反映 | 既存の `mergeHooks`・`computePlan`・`codex-trust` | 既存 | 更新 (1)–(6) |
| 8.1–8.4 | 残す仕組みの不変・整合 | 既存のテスト・自己適用 | — | — |

## Components and Interfaces
| Component | Intent | Requirements |
|-----------|--------|--------------|
| `lib/agent-definitions.mjs` | 固定の定義 5 つの内容を返す（設定・指揮役のモデルに依らない） | 3 |
| `delegate.mjs`（書き直し） | 固定の対応表で別の提供元の CLI を読み取り専用で起動する | 4 |
| `catalog.mjs`（縮小） | フック・配置物・区画から撤去したものを外し、静的な定義を `generated` に載せる | 1–3・5 |
| `plan.mjs`・`cli.mjs`（小さな追加） | 古い設定キーの案内 | 6 |

型・契約: 静的な定義は `{ path: string, content: string }[]`（既存の `generated.render` の戻り値の `files` と同じ形、`notices` は返さない）。入口は終了コード 0（子の成功）・子の終了コード・2（入口が止めた）を使い、現状の規約を保つ。

## Error Handling
- 導入先に撤去対象が最初から無い・古い設定キーが無いときも、更新は成功する（要件 7.6）。
- 設定の `subagents` に不正な値が残っていても、項目定義が無いので検査されず、更新は失敗しない（要件 6.2）。
- 入口: 引数の誤り・`--role implement`・CLI が無い・モデル名が求められない・指示のファイルが読めない・承認の省略が受け付けられないは、理由を示して終了コード 2 で終える（子は起動しない）。

## Testing Strategy
- **定義（新 `agent-definitions.test`）**: 5 つの定義の名前・モデル・推論量・権限（読み取り専用の 3 つは `tools: Read, Grep, Glob`）、設定・指揮役のモデルに依らず同じ内容を返すこと（3.1〜3.6）。
- **入口（`delegate.test` 書き直し）**: 引数（`--role implement`・不明な引数・指示のファイルなし）の拒否、固定の対応表（from×役割ごとの委任先・モデル・推論量・権限）、起動の引数列（承認の省略の有無、claude の環境変数の除去、読み取り専用）、Codex の一覧からのモデル名の選択（一覧なし・該当なしで停止し、案内に同じ提供元の定義が出る）（4.1〜4.6）。起動は、`PATH` に置いた偽の `codex`・`claude` で確かめる（既存のテストの流儀に合わせる）。
- **カタログ（`catalog.test`）**: フックの登録に撤去したスクリプトが無いこと、`files` と `package.json` の `files` の一致、サブエージェントの節が 8 行以下・区画全体が 20 行以下・英語・役割表と `--resolve-model` を含まないこと、両ツールの差が許される範囲であること（1.1・2.1・5.1〜5.5）。
- **設定（`config-schema.test`・`config.test`・`plan.test`・`cli.test`）**: 項目に `workflow`・`subagents` が無いこと、古いキー（不正な値を含む）があっても検査・補完・書き換えが起きず、案内だけが出ること（1.3・6.1〜6.3）。
- **更新の反映（`cli.e2e`）**: 旧い導入先（作業ブランチと子のモデルのフックの登録・配置物・12 個の旧い定義・古い設定キー・利用者のフック）に `update` を適用し、登録と配置物と 8 つの旧い定義が消え、5 つの定義が静的な内容になり、利用者のフックと古い設定が残り、案内と更新・削除の行が出ること。撤去対象が無い導入先でも成功すること（3.7・6.2・7.1〜7.6）。
- **不変（既存のテスト）**: 導入・kiro-gate・鮮度・codex-trust・stop-notice のテストが変更なしで成功する（8.1）。
- **全体**: `npm test`（8.2）。自己適用後に、撤去したフックの登録・配置物・旧い定義が無く、区画が要件 5 を満たすこと（8.4）。
- 前提の確認: 静的な定義の `model` が Claude Code のサブエージェントで効くこと、`codex exec`・`claude -p` を子として使えること、`claude -p --tools Read,Grep,Glob` が読み取り専用になることは、既存の仕組みで実機に確かめ済み（`subagent-delegation` の research と PoC。現行の `buildCliCommand` と同じ引数列を使う）。同じ引数列から変えないので、新しい PoC は作らない。
