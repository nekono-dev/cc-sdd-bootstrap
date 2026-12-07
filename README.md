# cc-sdd-bootstrap

[cc-sdd](https://github.com/gotalab/cc-sdd) を、次の 3 点を満たした状態で導入するツールです。cc-sdd の代わりに、こちらを実行します。

1. **cc-sdd が置くファイルを git に載せない**（`.gitignore` に除外行を追記する）
2. **子のエージェント（サブエージェント）を役割別のモデル・思考量で動かす**（Claude Code と Codex の両方）
3. **1 回のコマンドで上の 2 つ込みの cc-sdd 環境ができる**
4. **clone した先でも、セッションを開くだけで同じ環境になる**（セッション開始のフックが、導入し直す）

cc-sdd 本体は固定版（3.1.0）を使い、改造はしません。本ツールの側で差分を重ねます。

## 使い方

導入先のアプリのリポジトリのルートで実行します。

```bash
npx github:nekono-dev/cc-sdd-bootstrap            # Claude Code と Codex の両方
npx github:nekono-dev/cc-sdd-bootstrap --agents claude --lang en
```

| オプション | 内容 |
|---|---|
| `--agents <一覧>` | 導入する対象（`claude` / `codex` をカンマ区切り）。既定は設定ファイルの値、なければ両方 |
| `--lang <言語>` | cc-sdd の言語。既定は設定ファイルの値、なければ `ja` |
| `--dir <パス>` | 導入先（既定はカレントディレクトリ。git リポジトリのルートであること） |
| `--agent-guard` / `--no-agent-guard` | 役割別以外の子の起動を止めるフックを入れるか。既定は入れる（設定の `hooks.agentGuard` に残る） |
| `--dry-run` | 検査まで行い、導入先には何も書かない |

導入後は、新しくセッションを開き直してください（スキルと子の定義が読み込まれます）。
cc-sdd の使い方は本家のとおりです（Claude は `/kiro-spec-init`、Codex は `$kiro-spec-init` など）。

再実行すると、固定版・言語・モデル表の変更が反映されます。生成物は毎回作り直されるため、手編集は上書きされます。

## 導入先にできるもの

**[git]** はコミット対象、**[除外]** は `.gitignore` により git に載りません。

```
<アプリ>/
├─ .gitignore                    [git]  除外行が追記される
├─ .cc-sdd-bootstrap/settings.json [git] 共有設定（版・言語・対象・モデルの上書き・取得する本ツールの版）
├─ .cc-sdd-bootstrap/install.mjs [git]  インストーラ（フックから呼ばれ、導入し直す）
├─ .cc-sdd-bootstrap/require-cc-sdd-agent.mjs [git] 役割別以外の子の起動を止めるフックのスクリプト
├─ .claude/settings.json         [git]  フック（セッション開始・子の起動）が差し込まれる（既存の内容は残る）
├─ .codex/hooks.json             [git]  同上（Codex）
├─ CLAUDE.md / AGENTS.md         [除外] cc-sdd の標準文書に置き換え（既存があっても上書き）
├─ .claude/skills/kiro-*/        [除外] スキル（起動指示を書き換え済み）
├─ .claude/agents/cc-sdd-*.md    [除外] 役割別の子（Claude）
├─ .agents/skills/kiro-*/        [除外] スキル（Codex）
├─ .cc-sdd-bootstrap/ の残り     [除外] delegate.mjs（レビューを別の提供元へ任せる実行ファイル）、
│                                       tmp/（指示ファイルなど、子の作業用の置き場）、installed.json（導入済みの印）
├─ .codex/agents/cc_sdd_*.toml   [除外] 役割別の子（Codex）
├─ .codex/config.toml            [除外] Codex の権限設定（通信を許可。既存は上書き）
└─ .kiro/
   ├─ settings/                  [除外] 雛形
   ├─ steering/                  [git]  利用中に作られる
   └─ specs/                     [git]  利用中に作られる
```

`CLAUDE.md` と `AGENTS.md` は無条件で cc-sdd の標準文書に置き換わります（導入したリポジトリは cc-sdd のルールに従う、という方針です）。
利用者自身の `.claude/agents/` や `.codex/agents/` の定義は、名前が重ならない限りそのまま残ります。

## 役割別のモデル

cc-sdd のスキルは、子を「起動せよ」と書くだけで、どのモデルで動かすかを指定しません。
本ツールは、導入時に SKILL.md の起動指示へ「役割別の子の定義で起動する」の一文を差し込み（`patches/skills.json`）、役割別の定義を `.claude/agents/` と `.codex/agents/` に置きます。

| 役割 | 使われ方 | Claude | Codex |
|---|---|---|---|
| implement | 実装 | haiku / high | gpt-6-luna / high |
| investigate | 調査（探索・技術調査） | haiku / high | gpt-6-luna / high |
| review | レビュー・検証 | sonnet / medium | gpt-6.2-sol / medium |
| debug | 失敗の原因調査 | sonnet / medium | gpt-6.2-sol / medium |
| author | 仕様の作成 | sonnet / high | gpt-6.2-sol / high |

`.cc-sdd-bootstrap/settings.json` の `models` で、一部だけ上書きできます。

```json
{
  "format": 1,
  "models": {
    "claude": { "review": { "model": "opus", "effort": "high" } },
    "codex": { "review": { "model": "astra" } }
  }
}
```

- Claude の思考量は `low / medium / high / xhigh / max`、Codex は `low / medium / high / xhigh / max / ultra`。
- Codex のモデル名は、実行時に `codex debug models` の一覧と照らし、解決できなければ止まります。正式名（`gpt-6.2-sol`）のほか、短い名前（`sol`、`luna` など）も書けます。導入時に、一覧の正式名へ解決されます（同じ名前が複数の版にあるときは、最新の版。例: `sol` は `gpt-6.2-sol`）。版が決められないときは候補を出して止まります。Claude の別名（`haiku` など）は `claude` コマンドが解釈します。

### 子の指示文の言語

エージェント（モデル）が読む文は英語です。cc-sdd の `CLAUDE.md` / `AGENTS.md` にある「Think in English, generate responses in Japanese.」に合わせ、内部の思考は英語、利用者向けの出力だけ日本語にするためです。

- 英語にしているもの: 子の定義（`cc-sdd-*.md` / `cc_sdd_*.toml`）、SKILL.md へ差し込む文、`delegate.mjs`・`install.mjs`・`require-cc-sdd-agent.mjs` の出力（標準出力・標準エラー出力）、別の提供元へ渡すレビューの指示（SKILL.md が「英語で書く」と指示する）。
- 日本語のままのもの: 導入コマンド（`npx ...`）が利用者へ直接出す文と、この README。

### 子の作業場所

すべての子の定義に、「作業はプロジェクトのディレクトリの中で行う。作業用の一時ファイルは `.cc-sdd-bootstrap/tmp/` に置き、`/tmp` やプロジェクトの外には書かない」という決まりが入ります。
Codex の子は、何も書かないとホスト全体（`/tmp` など）へ作業用ファイルを作る傾向があるため、定義の中で縛っています（実機で確認済み）。これも文章による決まりで、仕組みとしての強制ではありません。

### Claude と Codex の違い

| | Claude Code | Codex |
|---|---|---|
| 定義 | `.claude/agents/cc-sdd-<役割>.md` | `.codex/agents/cc_sdd_<役割>.toml`（識別は `name` フィールド） |
| 起動の指定 | `subagent_type` で名指し（仕組みとして強制） | 指示文で名前を挙げて頼む（モデルが従う前提） |

### Codex の権限設定（`.codex/config.toml`）

Codex を使う設定では、導入のたびに `.codex/config.toml` を次の内容で**上書き**します（既存の内容は残りません）。

```toml
sandbox_mode = "workspace-write"

[sandbox_workspace_write]
network_access = true
```

- **通信の許可が必要な理由**: Codex が指揮役のとき、レビューを `claude -p` に任せます。Codex の標準のサンドボックスは通信を許さないため、許可がないと `claude -p` が応答せずに止まります（実機で確認済み。許可すると数秒で成功します）。
- 書き込みは、作業ツリーの中に限ったままです（`workspace-write`）。`danger-full-access` にはしません。
- Codex は、**プロジェクトを信頼するまで**、プロジェクトの設定（この設定と `.codex/agents/`）を読み込みません。信頼するのは利用者です（本ツールは承認を書き込みません）。信頼するまでは、通信は許されず、レビューの委任は失敗し、指揮役が自分でレビューします。
- チームで共有しない設定のため、`.gitignore` で除外します。利用者自身の `.codex/config.toml` は、この導入で置き換わります。残したい設定は、`~/.codex/config.toml` 側に置いてください。

信頼していないと「Untrusted project-local configuration is disabled」と出ます。初回に Codex が信頼を尋ねたら許可してください。

## 指揮役は指揮に徹する

指揮役（会話を進める側）は、実装・調査・原因調査・仕様の作成・レビューのすべてを、役割別の子に任せます。指揮役がするのは、利用者との対話、次の手の判断、子への範囲の指示、報告の受け取り、状態ファイル（`tasks.md`・`spec.json`）の更新、コミット、承認の取得だけです。会話が小さく保たれるので、指揮役のトークンを抑えられます。

- この決まりは、各スキルの SKILL.md の冒頭（実行手順の直前）へ「**Conductor (required)**」の段落として差し込まれます。スキルを実行する瞬間に読む位置なので、会話の最初に読む文書より強く効きます。`CLAUDE.md` / `AGENTS.md` は cc-sdd の標準のままで、手を加えません。
- 守らせるのは文章であり、仕組みとしては強制しません。役割別の定義以外の子の起動は、導入時に登録するフックが仕組みとして止めます（既定でオン。次の節）。指揮役が自分で作業することまでは、止めません。
- レビューは次の節のとおり、反対側の提供元へ任せます。

## 子の起動を止めるフック

導入時に、役割別の定義（Claude は `cc-sdd-<役割>`、Codex は `cc_sdd_<役割>`）**以外の子の起動を拒否する**フックを登録します（既定でオン）。SKILL.md の文章だけだと、指揮役が別の子を起動する余地が残るため、仕組みとして止めます。

- 置き場: スクリプト `.cc-sdd-bootstrap/require-cc-sdd-agent.mjs`（Claude・Codex 共通）をコミット対象として置き、`.claude/settings.json`（matcher は `Agent|Task`）と `.codex/hooks.json` の `PreToolUse` の先頭へ差し込みます。既存のフックは消えず、再導入しても増えません。
- 動作: Claude は `Agent` / `Task` ツールの `subagent_type`、Codex はツール名に `spawn_agent` を含む呼び出しの `agent_type` を見て、役割（`implement / investigate / review / debug / author`）の定義でなければ、終了コード 2 で拒否します。理由は指揮役へ返ります。入力が読めないなど、フック自身の不具合では通します。
- **利用者自身の子や、組み込みの子（`Explore` など）も拒否されます。** 使いたいものは、`.cc-sdd-bootstrap/settings.json` の `hooks.allowAgents` に足してください（スクリプトが実行のたびに読むので、再導入は不要です）。

```json
{ "hooks": { "agentGuard": true, "allowAgents": ["Explore", "my-agent"] } }
```

- 入れたくないときは `--no-agent-guard` で導入します（選択は `hooks.agentGuard` に残ります）。これは**新しく入れないだけ**で、以前に入れたものは取り除きません。外すには、`.claude/settings.json` と `.codex/hooks.json` の `require-cc-sdd-agent.mjs` を呼ぶ項目と、スクリプトを手作業で消します。
- Codex は、プロジェクトの信頼と、フックの承認（対話画面で許可）が要ります。`codex exec` は、未承認のフックを黙って飛ばします。本ツールは承認を書き込みません。
- Codex の実機での仕様: 子の起動のツール名は `collaborationspawn_agent`、種類は `tool_input.agent_type`。起動への指示文は暗号化されていてフックでは読めません。待ち受け（`wait_agent`）や子の中のツール（`Bash` など）も同じフックを通るため、スクリプトは子の起動だけを対象にします。

## レビューは別の提供元に任せる

多角的な観点を求められるレビュー工程は、指揮役（会話を進める側）と**反対の提供元**に任せます。トークンを抑えるだけでなく、別のモデルの目で見ることが目的です。

| 指揮役 | レビューを任せる先 | 使うモデル（役割表の review の行） |
|---|---|---|
| Claude Code | Codex（`codex exec`） | `gpt-6.2-sol` / medium |
| Codex | Claude Code（`claude -p`） | `sonnet` / medium |

- 対象は、`kiro-impl` のタスクごとのレビュー（修正後の再レビューを含む）と、`kiro-spec-batch` の仕様間の整合レビュー、`kiro-validate-impl` の最終検証のうち読み取りだけで済む観点（要件の網羅・設計との整合・タスク間の結合）です。最終検証の観点は**並列に**任せます（同時に最大 4 件）。テストの実行は、指揮役が自分で（または同じ提供元の `review` の子が）行います。`kiro-spec-tasks`・`kiro-spec-quick` などの軽い確認は、これまでどおり同じ提供元の `review` の子が行います。
- 任せた先は**読み取り専用**で動きます（Codex は read-only サンドボックス、Claude は `Read・Grep・Glob` と `git diff・log・show・status` だけ）。テスト結果は指揮役が指示に含めます。
- **相手の CLI が使えないとき**（未導入・未ログイン・失敗・時間切れ）は、再試行せず、**指揮役が自分でレビュー**（並列の場合は、失敗した観点だけ）します（`kiro-review` の手順を指揮役の会話の中で適用し、使えなかったことを 1 行で知らせます）。
- 任せた先から、さらに別の提供元へ任せることはしません（`CC_SDD_BOOTSTRAP_DELEGATED`）。
- 実行するコマンドは、導入時に SKILL.md へ書き込まれます。モデル名は `.cc-sdd-bootstrap/settings.json` の `models.<相手の提供元>.review` で変えられます。

```bash
node .cc-sdd-bootstrap/delegate.mjs --to codex --model gpt-6.2-sol --effort medium --instructions <指示のファイル>
```

終了コードは、成功が 0、使えない・失敗が 3 です。標準出力には、相手の**最後の返答だけ**を返します（Codex の経過の出力は数万トークンになるため、返しません）。

指示のファイルは、導入先の `.cc-sdd-bootstrap/tmp/`（git 除外・プロジェクトの中）に、毎回新しい名前で書きます。Codex の標準のサンドボックスは、作業ツリーの外へ書き込めないためです。

## 動作確認の状況

`hello` という小さな仕様を使い、要件から最終検証までを実機で通しました（検証用の作業場所は、導入先の中の別ディレクトリ）。

| 項目 | Claude が指揮役 | Codex が指揮役 |
|---|---|---|
| 子が定義どおりのモデルで動く | 確認済み（実装は haiku、指揮は sonnet） | 確認済み（`gpt-6-luna` / `gpt-6.2-sol`） |
| 仕様の作成・実装・最終検証の通し | 確認済み | 確認済み |
| 反対側へのレビュー委任 | 確認済み（Codex。差し戻しも確認） | 確認済み（Claude。全件の終了コードが 0） |
| 最終検証の並列委任 | 確認済み | 確認済み（3 観点） |
| 相手の CLI が使えないときの代替 | 単体の確認のみ | 未確認 |
| フックによる強制 | 確認済み | 確認済み（`worker` の起動は拒否、`cc_sdd_investigate` は通過） |
| clone 後の、セッション開始での自動導入 | 確認済み（初回で導入・2 回目は何もしない・既存のフックは残る） | 確認済み（初回の導入と知らせ。2 回目は未確認） |

トークン削減の効果は、定性的な見込みだけで、測っていません。

注意点: `kiro-impl` がコミットするのは、実装したファイルと `tasks.md` だけです。`.kiro/specs/<名前>/` の要件・設計などは、cc-sdd の標準どおり、利用者が別にコミットします。

## clone した先でも、セッション開始で導入される

導入物の大半は git に載らないため、別のマシンで clone した直後は、スキルも子の定義もありません。本ツールは、その起点として、導入先に次の 3 つを置いてコミットします。

- `.cc-sdd-bootstrap/settings.json`: 設定。`bootstrap.source` と `bootstrap.ref` に、取得する本ツールの場所と**版（コミット）**を固定して書く。
- `.cc-sdd-bootstrap/install.mjs`: インストーラ（依存なしの Node スクリプト）。
- セッション開始のフック（`.claude/settings.json` / `.codex/hooks.json`）: 開始時にインストーラを呼ぶ。

流れ:

1. セッションを開くと、フックが `install.mjs` を呼ぶ。
2. 導入済み（設定が変わっておらず、スキルもある）なら、**何もしない**（通信もしない）。
3. 未導入・設定の変更・導入物の欠けがあれば、`npx github:nekono-dev/cc-sdd-bootstrap#<固定した版>` で導入し直す。
4. 導入できたら、「いったん開き直してください」と知らせる。**そのセッションでは、まだ `/kiro-*` は使えません**（スキルは開始時に読み込まれるため。実機で確認済み）。開き直した次のセッションから使えます。

- フックの差し込みは機械的に行います。既存のフックは消さず、`SessionStart` の**先頭**（最初に実行される位置）へ 1 件を入れます。再導入しても増えません。既存の設定ファイルが JSON として壊れていれば、何も書かずに止まります。
- 版は、導入を実行した本ツールの版が自動で書かれます。更新するには、新しい版で `npx github:nekono-dev/cc-sdd-bootstrap` を実行し直し、変わった `settings.json` をコミットします。意図しない更新で、実行されるコードが変わることはありません。
- インストーラは、どんな失敗でも終了コード 0 で終わり、セッションを止めません（失敗は知らせるだけです）。複数のセッションが同時に始まっても、導入は 1 回です。
- Codex は、**プロジェクトの信頼と、フックの承認**（対話画面で許可）が必要です。本ツールは、どちらも書き込みません。`SessionStart` の先頭へ差し込むため、既存のフックの位置が 1 つずれ、承認の確認が再度出ることがあります。
- 取得には通信が必要です（`npx` と GitHub）。

## 動作の流れ

1. 前提検査（git リポジトリのルートか、Codex のモデル名が実在するか）
2. 空の一時ディレクトリで `cc-sdd@3.1.0` を実行（Claude 用・Codex 用を 1 回ずつ）
3. SKILL.md の書き換えと、子の定義・委任の実行ファイルの追加
4. 書き換えの目印が期待回数で見つかるかを検査（見つからなければ**何も配置せず**止まる）
5. `.gitignore` に不足行を追記 → 配置 → フックを差し込む → `.cc-sdd-bootstrap/settings.json` と導入済みの印を書く

## 作らないもの

アンインストール、上流で消えた古いファイルの掃除、委任結果の記録、導入済みのフックを取り除く処理（`--no-agent-guard` は、新しく入れないだけ）。cc-sdd 本体と同じく、再導入で上書きする方式です。

## 開発

```bash
npm test                              # 単体テスト（ネットワーク不要）
node bin/cc-sdd-bootstrap.mjs --dir <空の git リポジトリ> --dry-run
```

cc-sdd の版を上げるときは、`lib/stage.mjs` の `CC_SDD_VERSION` と `patches/skills.json` の目印を見直し、`--dry-run` で全箇所が当たることを確かめます。

## ライセンス

[LICENSE](LICENSE) を参照。
