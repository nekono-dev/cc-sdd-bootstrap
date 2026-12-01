# Design Document

## Overview
Claude Code で、調査・レビュー・デバッグの静的な定義（`cc-sdd-investigate-haiku`・`cc-sdd-review-sonnet`・`cc-sdd-debug-sonnet`）を `Agent` ツールで起動しようとすると、新しい関門 `delegate-gate` が、同じ役割の別の提供元への委任（`delegate.mjs`）が先に試みられたかを確かめる。試みられていなければ拒否し、実行するコマンド 1 件を示す。委任が終了コード 0 以外で終わっていれば（30 分以内）、静的な定義へ戻れる。成功していれば、新しい委任を求める。委任の結果は、`delegate.mjs` が終了時にリポジトリ単位の小さな記録へ書く。

**Purpose**: 規則を忘れた指揮役でも、起動の瞬間に仕組みが止めて次の 1 手を示すようにする（文面だけの規則が守られなかった事例への対策）。
**Users**: cc-sdd-bootstrap を導入した利用者と、その指揮役（Claude Code）。
**Impact**: フックの登録（Claude Code の `PreToolUse`・`Agent` のみ）と配置物 2 ファイルが増え、`delegate.mjs` に記録の書き込みが足される。Claude 用の運用の区画の起動の箇条が、実装と、調査・レビュー・デバッグに分かれる。

### Goals
- 委任を試みないままの静的な定義（調査・レビュー・デバッグ）の新規の起動を、拒否する。
- 委任が使えないときは、作業を止めずに静的な定義へ戻れる。
- 判定できないときは通し、誤作動で作業を止めない。

### Non-Goals
- 実装の定義・Codex 側・Codex が指揮役のときの強制。
- レビュー担当の `git diff` の食い違い、指示ファイルの雛形。

## Boundary Commitments

### This Spec Owns
- 委任の関門の判定の規則（対象の定義・拒否と許可の条件・30 分の期限・最新の記録で判定）と、拒否の文面。
- 委任の記録の形・置き場・書き込み（`delegate.mjs` の終了時）。
- Claude 用の運用の区画の起動の箇条の整理。
- 関門の配布（配置物 2 ファイル・フック登録 3 件・導入記録の対象）。
- 起動済みの担当の再開（`SendMessage`）の取り締まり: 担当の識別子（`agentId`）と役割の記録（`<sha256(root)>.agents/<agentId>.json`）、再開の判定（起動の判定と同じ `decideLaunch`）。

### Out of Boundary
- 委任の入口そのものの動作（起動する CLI・モデルの対応表・承認を省く指定・案内の文面）。記録の追加以外は変えない。
- `kiro-gate`・導入のフック・鮮度の確認・承認の記録（`codex-trust`）の動作。
- Codex 用の運用の区画。

### Allowed Dependencies
- Node の標準モジュールだけ（`node:fs`・`node:os`・`node:path`・`node:crypto`・`node:url`）。
- `delegate.mjs` と `delegate-gate.mjs` は、共有の純粋部品 `delegate-gate-rules.mjs` を読んでよい（配置物の入口 → 部品の一方向）。配置物は `lib/` を読まない。
- `lib/` は、カタログ（`lib/catalog.mjs`）に載せることでだけ配置物に関わる。

### Revalidation Triggers
- 記録の形・置き場・期限を変える（書き手と読み手の食い違い）。
- 静的な定義の名前（`cc-sdd-<役割>-<系統>`）の規則を変える（対象の判定）。
- Claude Code の子の起動のツール名・`tool_input` の項目が変わる（PoC の再確認）。
- `delegate.mjs` の終了コードの意味を変える（失敗の分類）。
- 区画の文章を変える（導入先は入れ直しになる。slim-phase3 で導入した判定のため）。

## Architecture

### Existing Architecture Analysis
- 配置物は「入口 `<名前>.mjs`＋純粋な判定 `<名前>-rules.mjs`」の組で、Claude Code・Codex の両方から `--tool claude|codex` で呼ばれる（`kiro-gate`）。登録は `lib/catalog.mjs` の `hooks` に並べ、`mergeHooks` が自分の印のある項目だけを書き換える。
- 判定できない・状態を読めないときは通す側（`kiro-gate`）。導入の失敗だけが止める側。
- `delegate.mjs` は、引数と指示ファイルの検査 → 提供元・モデルの決定 → 子の起動の順で、止める理由は `Stop` の例外で終了コード 2 にする。

### Architecture Pattern & Boundary Map
```mermaid
flowchart LR
  AG[Agent ツールの起動] --> HK[PreToolUse\ndelegate-gate.mjs]
  HK --> RULES[delegate-gate-rules.mjs\n判定・記録の形・文面]
  HK -- 読む --> REC[(一時ディレクトリ\n委任の記録)]
  DEL[delegate.mjs] -- 書く --> REC
  DEL --> RULES
  CAT[lib/catalog.mjs] -. 配る .-> HK
  CAT -. 区画の文章 .-> SEC[agent-section-claude.md]
```
- Selected pattern: 既存の関門の型（入口＋純粋な判定）。状態は `os.tmpdir()` 配下の小さな JSON。
- Existing patterns preserved: 判定できなければ通す・拒否の出力形式・原子的な書き込み・フック登録の印。
- New components: `delegate-gate.mjs`（入口）、`delegate-gate-rules.mjs`（純粋部品）。

### Technology Stack
| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Hook / CLI | Node.js 22+（ESM） | 関門・記録の書き込み | 外部パッケージなし |
| 状態 | JSON（`os.tmpdir()` 配下） | 委任の記録 | リポジトリの頂点のハッシュで引く |
| テスト | `node --test` | 判定・入口・配布の確認 | 入口の試験は既存のハーネスを使う |

## File Structure Plan

### Directory Structure
```
.agent-hooks/cc-sdd-bootstrap/
├── delegate-gate.mjs        # 入口: 標準入力を読み、判定を呼び、拒否なら標準出力へ書く（例外は通す）
├── delegate-gate-rules.mjs  # 純粋: 対象の判定・許可の判定・記録の検証と更新・記録の道筋・文面（delegate.mjs も読む）
test/
├── delegate-gate-rules.test.mjs  # 判定・記録・文面
└── delegate-gate.test.mjs        # 入口（標準入力・出力・記録ファイル）
```

### Modified Files
- `.agent-hooks/cc-sdd-bootstrap/delegate.mjs` — 指示ファイルを開けた後の `Stop` と子の結果を、記録に書く（1 か所に集約）。動作・出力は変えない。
- `lib/catalog.mjs` — フック 1 件（`PreToolUse`・matcher `Agent|Task`・`delegate-gate.mjs pre-tool-use --tool claude`・timeout 10）、`files` に 2 ファイル、Claude 用の区画の起動の箇条（実装／調査・レビュー・デバッグ）を足す。Codex 用の文章は変えない。
- `package.json` — `files` に 2 ファイルを足す。
- `.claude/settings.json`・`.agent-hooks/cc-sdd-bootstrap/agent-section-claude.md`・`install-record.json` — このリポジトリへの `update` の結果（生成物。手で編集しない）。
- `test/delegate.test.mjs` — 記録の書き込み（成功・失敗・Stop の分類・書き込み失敗でも動作が変わらない）を足す。
- `test/catalog.test.mjs`・`test/cli.e2e.test.mjs`・`test/package.test.mjs`・`test/plan-record.test.mjs` — フック数・配るファイルの一覧・区画の文章・指紋の対象の期待を更新する。
- `.kiro/steering/tech.md` — 関門の一覧に `delegate-gate` を足し、記録の置き場を 1 行で述べる。
- `.kiro/specs/delegate-enforcement/poc/impl_01.md` — 実機の PoC の記録（書式は `structure.md`）。

## System Flows

### 起動の判定
```mermaid
flowchart TD
  S[PreToolUse: Agent または Task] --> P{subagent_type が\ncc-sdd-investigate/review/debug-*}
  P -- いいえ または 判定できない --> A[許可]
  P -- はい 役割を決める --> R{記録を読む}
  R -- 読めない 壊れている --> A
  R -- 記録なし or 30分超 --> D1[拒否 委任を先に]
  R -- 最新が code 0 --> D2[拒否 委任を再び]
  R -- 最新が code 0 以外 かつ 30分以内 --> A
```

### 委任の記録
```mermaid
flowchart TD
  M[delegate.mjs main] --> V{引数の検査\n指示ファイルを開く}
  V -- 失敗 --> NR[記録しない 終了コード 2]
  V -- 成功 --> E{提供元・モデルの決定\n承認の指定の検査\n子の起動}
  E -- Stop --> W2[記録 code 2]
  E -- 子が終了 --> W[記録 code = 子の終了コード]
```
- 記録の書き込みの失敗は握りつぶし、出力・終了コードを変えない。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 記録が無ければ拒否 | delegate-gate-rules | `decideLaunch` | 起動の判定 |
| 1.2 | 1 行目に結論、2 行目にコマンド | delegate-gate-rules | `messageDeny` | 起動の判定 |
| 1.3 | 使えないときだけ起動できると示す | delegate-gate-rules | `messageDeny` | — |
| 1.4 | 委任後は結果で判定 | delegate-gate-rules・delegate | `decideLaunch`・`recordResult` | 両方 |
| 2.1 | 失敗の記録が 30 分以内なら許可 | delegate-gate-rules | `decideLaunch` | 起動の判定 |
| 2.2 | 期限内は何度でも許可 | delegate-gate-rules | `decideLaunch`（記録は消費しない） | 起動の判定 |
| 2.3 | 30 分超は記録なし扱い | delegate-gate-rules | `decideLaunch` | 起動の判定 |
| 2.4 | 役割ごとに判定 | delegate-gate-rules | `roleOf`・`decideLaunch` | 起動の判定 |
| 3.1 | 最新が成功なら拒否 | delegate-gate-rules | `decideLaunch` | 起動の判定 |
| 3.2 | コマンドを再び示す | delegate-gate-rules | `messageDeny` | — |
| 3.3 | 最新の記録で判定 | delegate-gate-rules | `recordResult`（置き換え） | 委任の記録 |
| 4.1 | 実装・他のツールに作用しない | delegate-gate-rules | `roleOf` | 起動の判定 |
| 4.2 | Codex に作用しない | catalog（登録） | claude のみ登録 | — |
| 4.3 | 判定できなければ通す | delegate-gate | 入力検査 | 起動の判定 |
| 4.4 | 記録が壊れていれば通す | delegate-gate-rules | `parseRecords` | 起動の判定 |
| 4.5 | 例外は通し標準エラーへ | delegate-gate | 例外処理 | — |
| 5.1 | 役割・時刻・終了コードを記録 | delegate | `recordResult` | 委任の記録 |
| 5.2 | 引数・指示ファイルの失敗は記録しない | delegate | 記録の位置 | 委任の記録 |
| 5.3 | 使えない理由は失敗として記録 | delegate | `Stop` の分類 | 委任の記録 |
| 5.4 | 書き込み失敗で動作を変えない | delegate | 例外の握りつぶし | 委任の記録 |
| 5.5 | 同じ役割は置き換え | delegate-gate-rules | `recordResult` | 委任の記録 |
| 6.1 | 起動の箇条を分ける | catalog | Claude 用の区画 | — |
| 6.2 | 先に委任・非 0 のときだけ静的な定義 | catalog | 区画の文章 | — |
| 6.3 | 実装は委任しない | catalog | 区画の文章 | — |
| 6.4 | 他の案内は保つ | catalog | 区画の文章（他の節は無変更） | — |
| 6.5 | Codex 用は変えない | catalog | 区画の文章（Codex は無変更） | — |
| 7.1 | 配る・登録する | catalog・package.json | `hooks`・`files` | — |
| 7.2 | 他のフックを保つ | hooks-merge（既存） | `mergeHooks` | — |
| 7.3 | 鮮度の対象 | catalog・plan（既存） | `files` の指紋 | — |
| 7.4 | このリポジトリに適用 | update・導入のフック | — | — |
| 7.5 | 標準モジュールだけ・配置物で完結 | delegate-gate* | import の制限 | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies | Contracts |
|-----------|--------------|--------|--------------|------------------|-----------|
| `delegate-gate-rules.mjs` | 配置物の純粋部品 | 判定・記録・文面 | 1.x, 2.x, 3.x, 4.1, 4.4, 5.5 | なし | Service |
| `delegate-gate.mjs` | 配置物の入口 | 入力・記録の読み取り・拒否の出力 | 4.2, 4.3, 4.5 | rules (P0) | Hook |
| `delegate.mjs`（既存） | 配置物の入口 | 記録の書き込み | 5.1–5.4 | rules (P0) | State |
| `lib/catalog.mjs`（既存） | 導入コマンド | 登録・配布・区画の文章 | 4.2, 6.x, 7.x | — | Service |

### 配置物 / delegate-gate-rules.mjs

##### Service Interface
```typescript
type Role = "investigate" | "review" | "debug";
type RoleRecord = { at: number; code: number };            // at: ミリ秒（Date.now）
type Records = Record<string, Partial<Record<Role, RoleRecord>>>; // キー: 指揮役（"claude" | "codex"）
type ParsedRecords = { ok: true; records: Records } | { ok: false };

const WINDOW_MS = 30 * 60 * 1000;

/** 静的な定義の名前（cc-sdd-<役割>-<系統>）から役割を返す。対象でなければ null */
function roleOf(subagentType: unknown): Role | null;

/** 記録ファイルの文字列を検証して読む。壊れている・形が違う（指揮役は claude・codex だけ）・どの記録でも at > now（未来の時刻）・整数でない終了コードは ok:false。now は呼び出し側が渡す整数のミリ秒 */
function parseRecords(text: string, now: number): ParsedRecords;

/** 記録に 1 件を書いた新しい記録を返す（同じ指揮役・同じ役割は置き換え。他は保つ） */
function recordResult(records: Records, from: string, role: Role, entry: RoleRecord): Records;

type Decision = { allow: true } | { allow: false; reason: string };
/** 起動の可否。records が null は「ファイルが無い」。壊れている場合は呼び出し側が ok:false で判定せず allow にする */
function decideLaunch(input: { role: Role; records: Records | null; now: number }): Decision;

/** 拒否の文面。1 行目: 結論、2 行目: 実行するコマンド 1 件、3 行目: 戻れる条件 */
function messageDeny(role: Role, kind: "none" | "succeeded"): string;

/** 記録ファイルの道筋 */
function recordPath(tmpdir: string, root: string): string;
```
- Preconditions: `now` は呼び出し側が渡す（部品は時計を読まない）。
- Postconditions: `decideLaunch` は、`from = "claude"` の記録だけを見る。最新の記録の `code === 0` → 拒否（`succeeded`）。`code !== 0` かつ `now - at <= WINDOW_MS` → 許可。記録なし・期限超過 → 拒否（`none`）。
- Invariants: 純粋（ファイル・時計・環境を読まない）。コマンドの文字列は `node .agent-hooks/cc-sdd-bootstrap/delegate.mjs --from claude --role <役割> --instructions <指示ファイル>`。

### 配置物 / delegate-gate.mjs（入口）
- 引数: `pre-tool-use --tool claude`。`--tool` が `claude` 以外・イベントが `pre-tool-use` 以外・入力が不正（JSON でない・`tool_name` が文字列でない・`tool_input` がオブジェクトでない）なら、何も出さず終了（許可）。
- `tool_name` が `Agent`・`Task` 以外なら許可。`roleOf(tool_input.subagent_type)` が `null` なら許可。
- 記録を読み（`recordPath(os.tmpdir(), root)`。`root` は自分の位置から求める）、ENOENT は `records = null`、それ以外の読み取りの失敗・`parseRecords` の失敗は許可。
- 拒否のときだけ、標準出力へ `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: <文面> } }` を 1 行で書く。例外は標準エラーへ 1 行書いて終了コード 0（許可）。

### 配置物 / delegate.mjs（既存。追加の責務）
- `main()` の、指示ファイルを開いた後の区間で、`Stop`（モデルの一覧が取れない・承認を省く指定が使えない・CLI を起動できない）は `code: 2` で、子が終了したときは `code: <終了コード>`（シグナル等で数値が無ければ 1）で記録する。引数の検査と指示ファイルを開く段階の `Stop` は記録しない。
- 書き込みは、既存の記録を読み（無い・壊れていれば空から）、`recordResult` で更新し、一時ファイルへ書いて rename する。いかなる失敗も握りつぶし、委任の出力・終了コードに影響させない。
- 記録のキーの `from` は `--from` の値。

##### State Management
- State model: `{ version: 1, records: Records }`。置き場: `os.tmpdir()/cc-sdd-bootstrap-delegate/<sha256(root)>.json`（ディレクトリは書き込み時に作る。モードは 0o600）。
- Consistency: 同時に書く場合は後勝ち（同じ役割の直近 1 件を失うだけ）。読み取りは書き込み中の中途半端なファイルを見ない（rename による置き換え）。

### lib / catalog.mjs（既存。区画の文章）
- Claude 用の `subagent-delegation` の節: 起動の箇条を 2 つにする。
  - 実装: `Agent` ツールで `cc-sdd-implement-haiku`。実装は別の提供元へ委任しない。
  - 調査・レビュー・デバッグ: 先に `node .agent-hooks/cc-sdd-bootstrap/delegate.mjs --from claude --role <investigate|review|debug> --instructions <file>` を実行し、終了コードが 0 以外のときだけ `cc-sdd-investigate-haiku`・`cc-sdd-review-sonnet`・`cc-sdd-debug-sonnet` を使う。委任を試みないまま起動すると、フックが拒否する。
  - 現在の独立した「Investigation, review, and debugging: use the other provider first…」の段落は、Claude 用では箇条に吸収して削る。他の段落（指示ファイルの置き場・書き込みを伴う子は 1 つずつ・指示ファイルに書く内容）は保つ。
- Codex 用の文章は 1 文字も変えない。

## Error Handling
- 関門は判定できない・例外のとき通す。拒否は、対象の起動で記録が無い・期限超過・最新が成功のときだけ。
- 記録の書き込みの失敗は、委任の結果に影響させない。
- 拒否の理由は日本語で、次に実行する 1 件のコマンドを含める。

## Testing Strategy

### Unit Tests（`delegate-gate-rules.test.mjs`）
- `roleOf`: 3 つの静的な定義の名前（`-haiku`・`-sonnet` 以外の系統の接尾辞も）→ 役割。`cc-sdd-implement-haiku`・他の名前・文字列でない値 → `null`（1.x, 4.1）。
- `decideLaunch`: 記録なし → 拒否（`none`）／失敗の記録が 30 分以内 → 許可／ちょうど 30 分・30 分超 → 境界の扱いを固定／最新が成功 → 拒否（`succeeded`）／別の役割の失敗は無関係／`codex` の記録は無関係（1.1, 2.1–2.4, 3.1）。
- `recordResult`: 同じ役割の置き換え・他の役割と他の指揮役を保つ（3.3, 5.5）。
- `parseRecords`: 壊れた JSON・未知の版・未来の時刻・整数でない終了コード・役割の不明 → `ok:false`（4.4）。
- `messageDeny`: 1 行目が結論、2 行目がコマンド 1 件（役割・`--from claude`・`--instructions` を含む）、3 行目が戻れる条件。`succeeded` でコマンドを再び示す（1.2, 1.3, 3.2）。

### Integration Tests（`delegate-gate.test.mjs`・`delegate.test.mjs`）
- 入口: 記録なしで `cc-sdd-review-sonnet` の起動 → 拒否の出力、実装の定義 → 出力なし、`Bash` など他のツール → 出力なし、不正な入力・`--tool codex`・壊れた記録 → 出力なしで終了コード 0（1.1, 4.1–4.5）。
- 受け入れの確認の順序（実際の記録ファイルを使う）: (a) 記録なしで拒否 → (b) 偽の CLI で `delegate.mjs` を失敗させた後に許可 → (c) 成功させた後に拒否 → (d) 実装の定義は常に許可（引き継ぎの受け入れ条件 (a)〜(d)）。
- `delegate.mjs`: 成功・子の失敗・モデルの一覧が取れない・CLI を起動できない → 記録される。引数の誤り・`--role implement`・指示ファイルが読めない → 記録されない。記録の書き込みが失敗しても出力・終了コードが同じ（5.1–5.4）。
- 配布: 登録（`PreToolUse`・matcher `Agent|Task`・claude のみ）、配るファイル・`package.json`、指紋の対象、`update` の冪等性と利用者のフックの保持（7.1–7.3）。
- 区画: Claude 用に 2 つの起動の箇条があり、Codex 用の文章が変更前と同一（SHA-256）、他の節が変わっていない（6.1–6.5）。

### 実機の PoC（`poc/impl_01.md`）
- 一時ディレクトリに導入し、`claude -p` で、静的な定義の起動が拒否されて理由が指揮役に届くこと、`tool_name`・`subagent_type` の実際の名前を確かめる（`tech.md` の PoC の決まり）。確かめられなかった点は、その旨を文書に書く。

## Migration Strategy
- 導入先は `update` で、配置物 2 ファイル・フック登録 1 件・新しい区画が配られる。区画の文章が変わるため、最初の入力で cc-sdd が入れ直される（slim-phase3 の移行と同じ）。
- 記録は一時ディレクトリの揮発した状態で、移行は不要。記録が無い間は、調査・レビュー・デバッグの静的な定義は拒否される（委任を先に実行する、という新しい規則の開始）。

## 追補: 再開（SendMessage）の取り締まり（要件 8）
- 入口 `delegate-gate.mjs` は 3 つの入力を扱う: `PreToolUse` の `Agent|Task`（従来）、`PostToolUse` の `Agent|Task`（記録）、`PreToolUse` の `SendMessage`（再開の判定）。引数は `pre-tool-use --tool claude` または `post-tool-use --tool claude` のちょうど 3 要素。
- 記録: `PostToolUse` で `tool_response.agentId` と、役割（`tool_input.subagent_type` が文字列ならそれだけで判定し、無いときだけ `tool_response.agentType`）を、担当ごとに 1 ファイル `<sha256(root)>.agents/<agentId>.json`（`{ version: 1, role, at }`）へ書く（一時ファイル → rename）。読み・更新・書きが無いので並行しても識別子を失わない（鍵は使わない）。識別子は `^[A-Za-z0-9_-]{1,100}$` だけを受け付ける。書いた後に、24 時間より古い記録を取り除く（できる範囲で行い、失敗しても無視する）。件数の上限は設けない（新しく書かれた記録は期限に当たらないので、並行する書き込みと取り除きが競合しない）。読めない記録・一時ファイルはファイルの更新時刻で古さを見る。静的な定義の起動でなければ書かない。
- 判定: `SendMessage` の `tool_input.to` が識別子の記録にあれば、その役割で `decideLaunch` を呼び、拒否なら `messageDeny(role, kind, "resume")` の文面で拒否する。記録に無い・判定できない・壊れている・例外は許可。
- 純粋部品に足す: `agentsDir`・`agentFile`・`isAgentId`・`serializeAgent`・`parseAgent(text, now)`・`planPrune(entries, now)`、`messageDeny` の第 3 引数（`"resume"` のとき「起動」を「再開」の文面にする）。
- フック登録（catalog）: `PreToolUse` matcher を `Agent|Task|SendMessage` に広げ、`PostToolUse` matcher `Agent|Task` を 1 件足す。
- 実機の根拠: `poc/impl_01.md`（`PostToolUse` の `tool_response.agentId`・`SendMessage` の `to` が `agentId`）。
