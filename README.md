# cc-sdd-bootstrap

[cc-sdd](https://github.com/gotalab/cc-sdd) を、次の 3 点を満たした状態で導入するツールです。cc-sdd の代わりに、こちらを実行します。

1. **cc-sdd が置くファイルを git に載せない**（`.gitignore` に除外行を追記する）
2. **子のエージェント（サブエージェント）を役割別のモデル・思考量で動かす**（Claude Code と Codex の両方）
3. **1 回のコマンドで上の 2 つ込みの cc-sdd 環境ができる**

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
| `--dry-run` | 検査まで行い、導入先には何も書かない |

導入後は、新しくセッションを開き直してください（スキルと子の定義が読み込まれます）。
cc-sdd の使い方は本家のとおりです（Claude は `/kiro-spec-init`、Codex は `$kiro-spec-init` など）。

再実行すると、固定版・言語・モデル表の変更が反映されます。生成物は毎回作り直されるため、手編集は上書きされます。

## 導入先にできるもの

**[git]** はコミット対象、**[除外]** は `.gitignore` により git に載りません。

```
<アプリ>/
├─ .gitignore                    [git]  除外行が追記される
├─ .cc-sdd-bootstrap.json        [git]  共有設定（版・言語・対象・モデルの上書き）
├─ CLAUDE.md / AGENTS.md         [除外] cc-sdd の標準文書に置き換え（既存があっても上書き）
├─ .claude/skills/kiro-*/        [除外] スキル（起動指示を書き換え済み）
├─ .claude/agents/cc-sdd-*.md    [除外] 役割別の子（Claude）
├─ .agents/skills/kiro-*/        [除外] スキル（Codex）
├─ .codex/agents/cc_sdd_*.toml   [除外] 役割別の子（Codex）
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

`.cc-sdd-bootstrap.json` の `models` で、一部だけ上書きできます。

```json
{
  "format": 1,
  "models": {
    "claude": { "review": { "model": "opus", "effort": "high" } },
    "codex": { "review": { "model": "gpt-6.2-astra" } }
  }
}
```

- Claude の思考量は `low / medium / high / xhigh / max`、Codex は `low / medium / high / xhigh / max / ultra`。
- Codex のモデル名は、実行時に `codex debug models` の一覧と照らし、無ければ止まります。

### Claude と Codex の違い

| | Claude Code | Codex |
|---|---|---|
| 定義 | `.claude/agents/cc-sdd-<役割>.md` | `.codex/agents/cc_sdd_<役割>.toml`（識別は `name` フィールド） |
| 起動の指定 | `subagent_type` で名指し（仕組みとして強制） | 指示文で名前を挙げて頼む（モデルが従う前提） |

**Codex の注意**: プロジェクト内の `.codex/agents/` は、そのプロジェクトを Codex に**信頼**させた後でないと読み込まれません（信頼していないと「Untrusted project-local configuration is disabled」と出ます）。
初回に Codex が信頼を尋ねたら許可してください。

## 動作の流れ

1. 前提検査（git リポジトリのルートか、Codex のモデル名が実在するか）
2. 空の一時ディレクトリで `cc-sdd@3.1.0` を実行（Claude 用・Codex 用を 1 回ずつ）
3. SKILL.md の書き換えと、子の定義の追加
4. 書き換えの目印が期待回数で見つかるかを検査（見つからなければ**何も配置せず**止まる）
5. `.gitignore` に不足行を追記 → 配置 → `.cc-sdd-bootstrap.json` を書く

## 作らないもの

アンインストール、旧導入物の移行、上流で消えた古いファイルの掃除、別提供元への委任の強制。cc-sdd 本体と同じく、再導入で上書きする方式です。

## 開発

```bash
npm test                              # 単体テスト（ネットワーク不要）
node bin/cc-sdd-bootstrap.mjs --dir <空の git リポジトリ> --dry-run
```

cc-sdd の版を上げるときは、`lib/stage.mjs` の `CC_SDD_VERSION` と `patches/skills.json` の目印を見直し、`--dry-run` で全箇所が当たることを確かめます。

## ライセンス

[LICENSE](LICENSE) を参照。
