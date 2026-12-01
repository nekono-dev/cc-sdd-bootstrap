# Design Document

## Overview
cc-sdd-bootstrap の `uninstall`（取り外し）と、その目的で作られた CLAUDE.md・AGENTS.md の区画の目印・案内文を撤去する。区画は「文書の末尾に書き足す運用の案内」だけになり、導入のフックは区画の有無と古さを「文書の末尾が区画の文章と一致するか」の 1 つで判定する。一致しないとき（古い形・区画が無い）は、cc-sdd を入れ直し、標準文書を作り直したうえで区画を書き足す。

**Purpose**: エージェントが毎回読む文書のノイズと分量を減らし、取り外しのための構造（コマンド・目印・区画専用の書き直し）を無くす。
**Users**: cc-sdd-bootstrap を導入した利用者と、そのエージェント。
**Impact**: コマンドの操作は `init`・`update` の 2 つになる。導入のフックの経路から「区画だけ書き直す」が消える。このリポジトリ自身の導入物（`.agent-hooks/`・`.claude/settings.json`・`.codex/hooks.json`・区画）も新しい形に更新する。

### Goals
- `uninstall` と取り外し専用の処理・テスト・文書を持たない。
- 区画から目印の行と「編集しない」案内を無くす。
- 古い形の区画を持つ導入先が、次の入力の導入のフックで新しい形に移る。

### Non-Goals
- BRW の改変、`.gitignore` の目印・フック登録の印の撤去。
- kiro-gate・install-freshness の挙動の変更。承認の記録の**書き込み**の挙動の変更。
- 区画の案内の内容の変更（delegate-enforcement が後で行う）。

## Boundary Commitments

### This Spec Owns
- 導入コマンドの操作の集合（`init`・`update`）と、`uninstall` 指定時の拒否の挙動。
- 運用の区画の形（目印なし・案内文なし・文書の末尾）と、その有無・古さの判定の規則。
- 古い形の区画を持つ導入先の移行（導入のフックの入れ直し）。
- 承認の記録の**取り除き**の撤去（書き込みは残す）。

### Out of Boundary
- 区画の案内の文面の内容（手順書の先読み・サブエージェントの使い方）。後続の delegate-enforcement が書き換える。
- `.gitignore` の目印の区画、フック登録の印（`/.agent-hooks/cc-sdd-bootstrap/`）。
- 設定の項目（`ccSdd.version`・`ccSdd.lang`・`codex.trustHooks`）の定義と、廃止済みキーの案内。
- cc-sdd 本体の入れ方（`npx` での取得・標準文書の書き出し）。

### Allowed Dependencies
- 配置物（`.agent-hooks/cc-sdd-bootstrap/`）は導入コマンド（`lib/`）を import しない。`lib/` は配置物の純粋部品を読んでよい（現行どおり）。
- 区画の文章の唯一の出どころは `lib/catalog.mjs` の `agentSections`。配置物の `agent-section-*.md` はそこから作られる。

### Revalidation Triggers
- 区画の書き足しの位置（文書の末尾）を変える変更 → 判定の規則（末尾一致）の再確認。
- 区画の文章の内容の変更（delegate-enforcement） → 判定が文章の全文一致なので、変更のたびに導入先は入れ直しになる。意図した動作として確認する。
- 導入物の指紋（install-freshness）の対象の変更。

## Architecture

### Existing Architecture Analysis
- 導入コマンドは「読み取り（`target`）→ 計画（`plan`、純粋）→ 適用（`target`）→ 承認の記録（`cli`）」の一方向。取り外しは、`target` の読み取りと並び順、`plan` の分岐、`cli` の承認の取り除きに入り込んでいる。
- 導入のフック（`install-cc-sdd.mjs`＋`install-rules.mjs`）は、`decideInstall`（純粋）の結果で `install`・`rewrite-section`・`skip`・`busy`・`fail` を分ける。

### Architecture Pattern & Boundary Map
```mermaid
flowchart LR
  CLI[lib/cli.mjs\ninit・update] --> TARGET[lib/target.mjs\n読み取り・適用]
  CLI --> PLAN[lib/plan.mjs\n純粋な計画]
  PLAN --> CATALOG[lib/catalog.mjs\n区画の文章]
  PLAN --> DEPLOY[配置物\nagent-section-*.md]
  HOOK[install-cc-sdd.mjs] --> RULES[install-rules.mjs\ndecideInstall・sectionIsCurrent]
  DEPLOY -. 読む .-> HOOK
```

- Selected pattern: 既存の型（入口＋rules）を保ち、撤去と判定の置き換えだけを行う。
- Existing patterns preserved: 純粋な判定と入出力の分離、`lib` → 配置物の一方向、`.gitignore` の目印の区画。
- New components: なし（新しい部品は 1 関数 `sectionIsCurrent` だけ）。

### Technology Stack
| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| CLI / Hook | Node.js 22+（ESM） | 撤去と判定の置き換え | 外部パッケージなし |
| テスト | `node --test` | 要件ごとの確認 | 既存の `test/` を更新 |

## File Structure Plan

### Modified Files
- `lib/cli.mjs` — `OPERATIONS` から `uninstall` を外し、使い方・成功表示・承認の取り除きの呼び出し（`isUninstall`・`removal`）を削る。
- `lib/plan.mjs` — `uninstall` の分岐、`removed`、`removeHooks`/`removeBlock` の import、`allowed` の `uninstall` の許可、`AGENT_SECTION_MARKERS` の使用を削る。`renderAgentSection` は目印なしの本文（`sections` を空行でつないだ文章＋末尾の改行）にする。
- `lib/target.mjs` — `readSnapshot` の `operation` 引数と `uninstall` の分岐、`orderedChanges` の取り外し用の順序を削る。
- `lib/catalog.mjs` — `AGENT_SECTION_MARKERS` を削り、`bootstrap-intro` の「編集しない」案内 2 文を削る（残りは「作業の前に steering を読む」の 1 文）。
- `lib/blocks.mjs` — `removeBlock`・`findBlock`・`replaceBlock` を削る（`upsertBlock`・`GITIGNORE_MARKERS` は `.gitignore` 用に残す）。
- `lib/hooks-merge.mjs` — `removeHooks` を削る（`filteredRoot` は `mergeHooks` が使うので残す）。
- `.agent-hooks/cc-sdd-bootstrap/install-rules.mjs` — `SECTION_BEGIN_MARKER`・`SECTION_END_MARKER`・`findSectionRange`・`inspectSection`・`validateSectionText`・`replaceSection`・`messageSectionRewritten` と、`decideInstall` の `rewrite-section` を削る。`sectionIsCurrent` を足し、`decideInstall` の区画の材料を `sectionCurrent`（両ツールが現行か）にまとめる。`messageBlocked` の `section` の種類を削る。
- `.agent-hooks/cc-sdd-bootstrap/install-cc-sdd.mjs` — `readSectionState`・`performSectionRewrite`・`SectionRewriteError` と `rewrite-section` の分岐（session-start・user-prompt-submit の両方）を削る。`appendSection` に空行の区切りを足す。
- `.agent-hooks/cc-sdd-bootstrap/codex-trust.mjs`・`codex-trust-rules.mjs` — `mode "remove"`・取り除きの差分計算・メッセージを削る（`write` は変えない）。
- `.agent-hooks/cc-sdd-bootstrap/agent-section-{claude,codex}.md` — `update` が再生成する（目印・案内なし）。手で編集しない。
- `.claude/settings.json`・`.codex/hooks.json`・`.cc-sdd-bootstrap.json`・`.gitignore`・`CLAUDE.md`・`AGENTS.md` — このリポジトリ自身の更新（`update` と導入のフックの結果。生成物はコミットしない）。
- `README.md`・`.kiro/steering/tech.md` — `uninstall` の説明・判断を削る（README は 17・22・39・80・82 行付近）。
- `test/` — 取り外し・目印・書き直しのテストを削り、`sectionIsCurrent`・移行・`uninstall` の拒否のテストを足す（下の Testing Strategy）。

## System Flows

### 導入のフックの判定（区画まわり）
```mermaid
flowchart TD
  A[入力・セッション開始] --> B{設定・状態・版・記録した道筋\n現行の判定}
  B -- 要導入 --> I[install]
  B -- 揃っている --> C{両文書の末尾が\n区画の文章と一致}
  C -- 一致 --> S[skip]
  C -- 不一致 古い形・区画なし --> I
  I --> D[cc-sdd を入れ直す\n標準文書を作り直す]
  D --> E[区画を空行を挟んで書き足す]
```
- 一致の判定は、改行の種類（CRLF）を揃え、文書側の末尾の空白・改行を除いて行う。
- 配置物の区画の文章が読めないときは「比べられない」ので現行とみなす（`skip` 側）。
- 失敗は現行の `install` の失敗として記録し、次の入力を止める。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 操作は init・update だけ | `lib/cli.mjs` | `parseArgs` | — |
| 1.2 | `uninstall` は変更せず使える操作を示す | `lib/cli.mjs` | `parseArgs`（usage-error）・`buildUsage` | — |
| 1.3 | 使い方に `uninstall` なし | `lib/cli.mjs` | `buildUsage` | — |
| 1.4 | README の取り外しの記述なし | `README.md` | — | — |
| 1.5 | steering に取り外しの記述なし | `tech.md` | — | — |
| 1.6 | 取り外し専用の処理・テストなし | `plan`・`target`・`blocks`・`hooks-merge`・`codex-trust*`・`test/` | 削除 | — |
| 2.1 | 目印の行を書かない | `lib/plan.mjs`・`lib/catalog.mjs` | `renderAgentSection` | — |
| 2.2 | 「編集しない」案内なし | `lib/catalog.mjs` | `agentSections` | — |
| 2.3 | 運用の案内の内容を保つ | `lib/catalog.mjs` | `agentSections`（steering・skill・subagent の節は無変更） | — |
| 2.4 | 区画の有無を文面で判定 | `install-rules.mjs` | `sectionIsCurrent` | 判定 |
| 2.5 | 文面が違えば入れ直す | `install-rules.mjs`・`install-cc-sdd.mjs` | `decideInstall` | 判定 |
| 2.6 | 区画だけの書き直しなし | `install-rules.mjs`・`install-cc-sdd.mjs` | 削除 | 判定 |
| 3.1 | 古い形は入れ直して新しい形へ | `install-rules.mjs` | `sectionIsCurrent`（不一致） | 判定 |
| 3.2 | `update` で配置物と区画の文章を更新 | `lib/plan.mjs` | `computePlan` | — |
| 3.3 | 移行後は区画 1 つ・目印なし | `install-cc-sdd.mjs` | `appendSection` | 判定 |
| 3.4 | 移行の失敗は理由と再試行を示して止める | `install-cc-sdd.mjs` | 現行の `install` の失敗 | 判定 |
| 3.5 | 現行なら入れ直さない | `install-rules.mjs` | `decideInstall`（skip） | 判定 |
| 4.1 | `.gitignore` の区画を保つ | `lib/blocks.mjs`・`lib/plan.mjs` | `upsertBlock` | — |
| 4.2 | フック登録の印・他のフックを保つ | `lib/hooks-merge.mjs` | `mergeHooks` | — |
| 4.3 | 承認の記録の書き込みを保つ | `codex-trust*.mjs`・`lib/cli.mjs` | `applyCodexTrust` mode write | — |
| 4.4 | 設定 3 項目を保つ | `config-schema.mjs` | 無変更 | — |
| 4.5 | 廃止キーの案内を保つ | `lib/plan.mjs`・`lib/cli.mjs` | `OBSOLETE_CONFIG_KEYS` | — |
| 5.1 | `.cc-sdd-bootstrap.json` に廃止キーなし | 設定ファイル | 既存の削除差分をコミット | — |
| 5.2 | steering の `autoApprove` 記述 | `project-rules.md` | 更新済み | — |
| 5.3 | 自身の導入物を新しい形に | `update` の結果 | — | — |
| 5.4 | `.codex/hooks.json` に BRW なし | `.codex/hooks.json` | 更新済み | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies | Contracts |
|-----------|--------------|--------|--------------|------------------|-----------|
| `cli.mjs` | 入口 | 操作を `init`・`update` に絞る | 1.1–1.3, 4.3 | plan・target (P0) | Service |
| `plan.mjs` / `catalog.mjs` | 純粋 | 目印なしの区画の文章を作る | 2.1–2.3, 3.2, 4.x | catalog (P0) | Service |
| `install-rules.mjs` | 配置物の純粋判定 | 末尾一致で区画を判定 | 2.4–2.6, 3.1, 3.5 | なし | Service |
| `install-cc-sdd.mjs` | 配置物の入口 | 入れ直しと区画の書き足し | 2.5, 3.3, 3.4 | install-rules (P0) | State |
| `codex-trust*.mjs` | 配置物 | 書き込みだけを残す | 1.6, 4.3 | なし | Service |

### 配置物 / install-rules.mjs

##### Service Interface
```typescript
/** 文書の末尾が配置物の区画の文章と一致するか。改行の種類を揃え、両側の末尾の空白を除いて比べる */
function sectionIsCurrent(docText: string | null, sectionText: string): boolean;

type InstallFacts = {
  // 既存の config / state / lock / failure / missingFiles に加え、
  sectionCurrent: { claude: boolean; codex: boolean }; // sectionPresent・sectionStale を置き換える
};
type InstallDecision =
  | { action: "fail"; reason: string }
  | { action: "busy"; stale: boolean }
  | { action: "install"; reason: "failed" | "no-state" | "config-changed" | "files-missing" | "section-outdated" }
  | { action: "skip" };   // "rewrite-section" は無くなる
```
- Preconditions: `sectionText` は配置物の区画の文章。読めないときは呼び出し側が「現行」として扱う。
- Postconditions: 文書が `null`（読めない・無い）なら `false`。
- Invariants: 判定は純粋で、ファイルを読まない。

##### State Management（install-cc-sdd.mjs）
- `appendSection(tool, doc)`: 標準文書が空でなければ、末尾が改行でないとき改行を足し、さらに空行 1 つを挟んで区画の文章を書き足す。
- 区画の不一致は理由 `section-outdated` の `install` になり、既存の失敗の記録・導入中の印・導入の期限をそのまま使う。

**Implementation Notes**
- Integration: `decideInstall` の順序は「設定の誤り → 導入中の印 → 失敗の記録 → 状態の欠け → 版・言語 → 記録した道筋の欠け → 区画が現行でない → 省く」。
- Validation: 区画の文章が空のときは、現行どおり書き足しを失敗にする。
- Risks: 区画の文章を変えるたびに全導入先が 1 回入れ直しになる（Revalidation Triggers に記載）。

### lib / cli.mjs
```typescript
const OPERATIONS: Set<"init" | "update">;
parseArgs(argv): { kind: "help" } | { kind: "usage-error"; message: string } | { kind: "run"; operation: "init" | "update" };
```
- `uninstall` は `未知の操作です: uninstall` と使い方（`init`・`update` を含む）を標準エラーに出し、終了コード 1。ファイルは読まない・書かない。

## Error Handling
- 導入のフック: 区画の書き足し・標準文書の作り直しの失敗は、現行の導入の失敗として記録し、理由と再試行のコマンドを示して次の入力を止める。「区画だけの失敗」という別の種類はなくなる。
- 導入コマンド: `.gitignore` の目印が壊れているときの `MARKERS_BROKEN` は残す（`.gitignore` の区画のため）。区画（CLAUDE.md・AGENTS.md）の目印に関する中止は無くなる。

## Testing Strategy

### Unit Tests
- `sectionIsCurrent`: 一致・末尾の空白や CRLF の違い・古い形（目印あり）・区画なし・文書が `null` で、期待どおりの真偽（2.4, 3.1）。
- `decideInstall`: 区画が現行でないとき `install`（`section-outdated`）、現行なら `skip`、`rewrite-section` を返さない（2.5, 2.6, 3.5）。
- `computePlan`: `init`・`update` の計画に目印の行が無い区画の文章が入る。`uninstall` は `TypeError`（1.1, 2.1, 3.2）。
- `parseArgs`・`buildUsage`: `uninstall` は usage-error、使い方に含まれない（1.1–1.3）。
- `renderAgentSection`・`agentSections`: 目印の行・「編集しない」の案内を含まず、steering・skill・subagent の節を保つ（2.1–2.3）。

### Integration Tests
- 導入のフック: 古い形の文書（目印あり）で次の入力が `install` になり、完了後に区画が 1 つ・目印なしで末尾にある（3.1, 3.3）。現行の文書では cc-sdd を入れ直さない（3.5）。
- 区画の書き足しの失敗で、理由と再試行のコマンドを示して入力が止まる（3.4）。
- `update` で `.claude/settings.json`・`.codex/hooks.json` の利用者の他のフックが保たれる、`.gitignore` の区画が更新される、承認の記録が書かれる（4.1–4.3）。
- 廃止済みキーが残る設定で `update` が成功し、案内が出る（4.5）。

### 撤去の確認（静的）
- `uninstall`・`removeHooks`・`removeBlock`・`rewrite-section`・`SECTION_BEGIN_MARKER`・承認の `remove` への参照が、`lib/`・`.agent-hooks/`・`test/`・README・steering（roadmap の履歴を除く）に残っていない（1.4–1.6）。
- このリポジトリ自身で `update` 後に `CLAUDE.md`・`AGENTS.md` へ目印の行が無い（5.3）。

## Migration Strategy
```mermaid
flowchart TD
  U[導入先で update] --> F[agent-section-*.md が目印なしの文章に更新]
  F --> P[次の入力で導入のフックが末尾一致を判定]
  P -- 古い形 --> R[cc-sdd を入れ直し 区画を書き足し 目印なし]
  P -- 現行 --> K[何もしない]
```
- 回復: 入れ直しが失敗した場合は、案内の再試行のコマンド（`node .agent-hooks/cc-sdd-bootstrap/install-cc-sdd.mjs`）で再実行できる。
- 注意: 古い形の導入先で、区画の後ろに利用者が書き足した行があるとき、入れ直しで標準文書ごと作り直される（生成物でコミットしない文書のため許容）。README に 1 行で記す。
