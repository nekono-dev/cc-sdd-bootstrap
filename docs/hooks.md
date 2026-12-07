# フックで子の起動を強制する（任意・手動の設定）

cc-sdd-bootstrap は、フックを**導入しません**。SKILL.md の文章で「主作業は子に任せる」と指示するだけで、守るかどうかは指揮役（会話を進める側）次第です。
指揮役が子を使わずに作業したり、役割別の定義以外の子を起動したりするのを**仕組みとして止めたい**場合に、導入先のチームの判断で、次の手順でフックを登録します。

> このページは、このツール（cc-sdd-bootstrap）のリポジトリにだけあります。導入先のリポジトリには置かれません。導入先で設定するときは、このページを見て行ってください。

## できること

| フック | 止めるもの | 対象 |
|---|---|---|
| `require-cc-sdd-agent.mjs` | 役割別の定義（`cc-sdd-implement` / `investigate` / `review` / `debug` / `author`）以外の子の起動 | Claude Code |

止められない・扱わないもの: 指揮役が子を使わずに自分でファイルを編集すること、レビューを別の提供元へ任せること（`delegate.mjs`。これは SKILL.md の文章で指示される）。

## Claude Code への登録（動作確認済み）

前提: Claude Code 2.1 系で確認しました。

1. 導入先のリポジトリに、フックのスクリプトを置きます。

   ```bash
   mkdir -p .claude/hooks
   cp <このツールのリポジトリ>/docs/examples/require-cc-sdd-agent.mjs .claude/hooks/
   ```

2. 導入先の `.claude/settings.json` に、次を足します（`hooks` が既にあれば、`PreToolUse` の配列に 1 件を追加します）。同じ内容が [examples/claude-settings.json](examples/claude-settings.json) にあります。

   ```json
   {
     "hooks": {
       "PreToolUse": [
         {
           "matcher": "Agent|Task",
           "hooks": [
             { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/require-cc-sdd-agent.mjs\"", "timeout": 10 }
           ]
         }
       ]
     }
   }
   ```

3. `.claude/hooks/` と `.claude/settings.json` を、チームで共有するならコミットします。cc-sdd-bootstrap の `.gitignore` は、これらを除外しません。
4. Claude Code を開き直します。

動作: `subagent_type` が役割別の定義の名前でなければ、その子の起動が拒否され、理由が指揮役に返ります。指揮役は、指示に従って役割別の定義で起動し直します。入力が読めないときなど、フック自身の不具合では止めずに通します。

確認の方法（任意）: 次のように頼むと、拒否されることを見られます。

```text
Agent ツールを subagent_type=general-purpose で 1 回だけ呼んでください。
```

### 注意

- 任意の組み込みの子（`Explore` など）や、利用者自身が定義した子も拒否されます。使いたい場合は、スクリプトの正規表現に名前を足してください。
- 子の名前の規則は `cc-sdd-<役割>` です。役割の名前を変える場合は、スクリプトも合わせます。

## Codex への登録（未確認）

Codex でも、プロジェクトの `.codex/hooks.json` にフックを登録できます。ただし次の点は、この手順では**確認していません**。

- 子（カスタムエージェント）の起動が、フックの `PreToolUse` の対象になるか、そのときのツール名と入力の形。
- そのため、Claude Code 用のスクリプトをそのまま使えるかどうかは分かりません。

登録の流れ（フックの登録そのものの形式）は次のとおりです。

1. 導入先の `.codex/hooks.json` に、`PreToolUse` を足します（形式は Claude Code とほぼ同じで、`command` にスクリプトを指定します）。

   ```json
   {
     "hooks": {
       "PreToolUse": [
         {
           "hooks": [
             { "type": "command", "command": "node \"$(git rev-parse --show-toplevel)/.codex/hooks/<スクリプト>.mjs\"", "timeout": 10 }
           ]
         }
       ]
     }
   }
   ```

2. **承認が必要です。** Codex のフックは、人が対話画面で承認するまで動きません（`codex exec` は未承認のフックを黙って飛ばします）。cc-sdd-bootstrap は、承認を自動では書き込みません。Codex を対話で起動し、フックの承認を求められたら許可してください。
3. スクリプトの入力の形は、実際の入力を一度記録して確かめてから、拒否の条件を書いてください。

## 外す方法

登録した `PreToolUse` の項目と、`.claude/hooks/require-cc-sdd-agent.mjs` を削除します。cc-sdd-bootstrap の再実行は、これらに触れません。
