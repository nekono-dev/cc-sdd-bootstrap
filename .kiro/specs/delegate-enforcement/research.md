# Research & Design Decisions

## Summary
- **Feature**: `delegate-enforcement`
- **Discovery Scope**: Extension（既存の関門の型に 1 つ足し、委任の入口に記録の書き込みを足す。外部の依存なし）
- **Key Findings**:
  - フックの入力は、Claude Code の子の起動が `tool_name: "Agent"`、`tool_input.subagent_type` に定義名を持つ（subagent-delegation の research.md に、実機検証の結果として記録済み。削除済みの `subagent-check` が同じ入力を使っていた）。再確認は実装段階の PoC で行う。
  - 導入コマンドのフック登録は `matcher` に対応済み（`lib/hooks-merge.mjs`）。登録の追加は `catalog.hooks` への 1 項目で済む。
  - 配置物の指紋（鮮度の確認）は `catalog.files` に載せれば自動で対象になる（`lib/plan.mjs`）。要件 7.3 に追加の処理は要らない。
  - 状態の置き場は、`kiro-gate` が `os.tmpdir()` 配下に「リポジトリの頂点のハッシュ」で作る形が前例にある。`delegate.mjs` はセッション ID を知らないので、リポジトリ単位で引く。

## Research Log

### フックの入力と拒否の出力
- **Context**: 要件 1.1・1.2・4.3。
- **Sources Consulted**: `.kiro/specs/subagent-delegation/research.md`（「子のモデルの見え方」）、`kiro-gate.mjs` の PreToolUse の出力。
- **Findings**: 拒否は `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason } }` を標準出力へ書く（`kiro-gate` と同形）。`tool_name` が文字列でない・`tool_input` がオブジェクトでないときは判定できない扱い（通す）。
- **Implications**: 登録は `matcher: "Agent|Task"`（古い版でツール名が `Task` の可能性への備え。拒否の判定は `subagent_type` の名前で行い、ツール名には依らない）。

### 状態（記録）の置き場と形
- **Context**: 要件 5。`delegate.mjs` は呼び出し元のセッション ID を知らない。
- **Findings**: `os.tmpdir()/cc-sdd-bootstrap-delegate/<sha256(リポジトリの頂点)>.json`。形は `{ version: 1, records: { "<from>": { "<role>": { at: <ミリ秒>, code: <整数> } } } }`。`from` で分けるのは、Codex が指揮役のときの委任の記録が、Claude 側の判定に混ざらないようにするため。
- **Implications**: 読みは「ファイルが無い」と「壊れている」を区別する（無い＝記録なし＝拒否、壊れている＝判定できない＝通す）。書きは一時ファイルへ書いて rename（既存の `saveState` と同じ流儀）。読み取りと書き込みの間の競合は許容する（同じ役割の記録の置き換えだけで、失う情報は直近の 1 件）。

### 「使えない」と「引数の誤り」の区別（要件 5.2・5.3）
- **Context**: 存在しない指示ファイルを渡して終了コード 2 を出すだけで、静的な定義へ逃げられてはいけない。
- **Findings**: `delegate.mjs` の `main()` は、`parseArgs`（引数の誤り・実装の役割）→ `openInstructions`（指示ファイル）→ `decide`（モデルの一覧）→ 承認を省く指定の検査 → 子の起動、の順。前 2 段の停止は「使えない」ではない。後 3 段の停止と子の終了コードは「委任を試みた」結果。
- **Implications**: 指示ファイルを開けた時点以降の `Stop` と子の結果を、記録の対象にする。記録は `finally` の手前の 1 か所に集約する。

### 再開（SendMessage）は関門の外
- **Findings**: 元の事例では、レビュー担当を「追加の指示を送って再開する」形で繰り返していた。再開は `Agent` ツールの起動ではなく別のツール（`SendMessage`）で、`tool_input` は宛先の ID を持ち、定義名を持たない。
- **Implications**: この関門は「静的な定義の新規の起動」だけを止める。起動後の再開は止められない（既に許可された起動の続き）。成功の記録の後に、以前の起動を再開して使い続ける抜けが残る。範囲外とし、Revalidation Triggers と積み残しに記録する。

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| A. 新しい関門 `delegate-gate`＋共有の純粋部品（採用） | 入口と判定を既存の型で分け、記録の形・場所・文面を判定の部品に置く。`delegate.mjs` は記録の書き込みだけに同じ部品を使う | 既存の型に沿う。判定が純粋でテストしやすい | `delegate.mjs` が別の関門の判定の部品を読む（前例: `codex-trust.mjs`） | 要件 4.2（Codex に作用しない）は登録しないことで満たす |
| B. `kiro-gate` に分岐を足す | 既存の PreToolUse に `Agent` の分岐 | 登録が増えない | 状態の単位が違う（セッション対リポジトリ）。1 つの関門に責務が混ざる | 不採用（利用者の方針: 関門ごとに配置物を分ける） |
| C. 指揮役のモデルが自分で記録する | 文面で記録を促す | コード不要 | 守られない（今回の事例そのもの） | 不採用 |

## Design Decisions

### Decision: 判定の部品を `delegate-gate-rules.mjs` に置き、`delegate.mjs` も読む
- **Rationale**: 記録の場所・形・期限が書き手と読み手で食い違うと強制が空振りする。1 か所に置く。
- **Trade-offs**: 配置物どうしの読み込みを避ける決まり（`structure.md`）の例外になる。`delegate.mjs` はすでに `codex-trust.mjs` を読む前例があり、判定の部品（純粋）だけを読むので、方向は入口 → 部品の一方向を保つ。

### Decision: 失敗は終了コード 0 以外すべて
- **Rationale**: 利用者の判断（brief）。入口が止まった 2 と、子の CLI が失敗した 1 などを区別しない。

### Decision: 期限は 30 分、記録は役割ごと・最新 1 件
- **Rationale**: brief のとおり。再レビューのたびに新しい記録で置き換わる。

## Risks & Mitigations
- 再開（SendMessage）で関門を迂回できる → 範囲外として明記し、積み残しに追加。成功の記録の後も、新規の起動は止まるので、文面と合わせて抑止する。
- 記録の置き場（`os.tmpdir()`）が消える・読めない → 記録なしの扱い（拒否）ではなく、読めないときは「判定できない＝通す」。ファイルが無いだけなら拒否になる（委任の実行前なので正しい）。
- 同じ checkout で複数のセッションが同時に動く → 記録は共有される（片方の失敗の記録が他方の許可になりうる）。許容し、要件の範囲外とする。
- ツール名が `Agent` でなくなる版 → matcher に `Task` を併記。実装段階の PoC で、使用中の版の名前を確認する。
