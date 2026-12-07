# フックで子の起動を強制する（任意・手動の設定）

cc-sdd-bootstrap が導入するフックは、セッション開始のインストーラの呼び出し（[README](../README.md)）だけです。ここに書く、子の起動を止めるフックは、**導入しません**。SKILL.md の文章で「主作業は子に任せる」と指示するだけで、守るかどうかは指揮役（会話を進める側）次第です。
指揮役が子を使わずに作業したり、役割別の定義以外の子を起動したりするのを**仕組みとして止めたい**場合に、導入先のチームの判断で、次の手順でフックを登録します。

> このページは、このツール（cc-sdd-bootstrap）のリポジトリにだけあります。導入先のリポジトリには置かれません。導入先で設定するときは、このページを見て行ってください。

## できること

| フック | 止めるもの | 対象 |
|---|---|---|
| `require-cc-sdd-agent.mjs` | 役割別の定義（`cc-sdd-implement` / `investigate` / `review` / `debug` / `author`）以外の子の起動 | Claude Code |
| `require-cc-sdd-agent-codex.mjs` | 役割別の定義（`cc_sdd_*`）以外の子の起動 | Codex |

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
- 子の名前の規則は、Claude が `cc-sdd-<役割>`、Codex が `cc_sdd_<役割>` です。役割の名前を変える場合は、スクリプトも合わせます。

## Codex への登録（動作確認済み）

前提: Codex CLI 0.174 で確認しました（ツール名などは版で変わる可能性があります）。

実機で分かったこと:

- 子の起動（`spawn_agent`）は、`PreToolUse` の対象になります。ツール名は `collaborationspawn_agent`、子の種類は `tool_input.agent_type` に入ります。
- 終了コード 2 で起動が拒否され、理由が指揮役に返ります（「Tool call blocked by PreToolUse hook: …」）。指揮役は、別の子で再試行せず、拒否を報告して止まることもあります。
- 子の起動への指示文（`message`）は暗号化されていて、フックでは読めません。
- 待ち受け（`wait_agent`）や、子の中で実行されるツール（`Bash` など）も、同じフックを通ります。そのためスクリプトは、ツール名に `spawn_agent` を含むものだけを対象にします。

手順:

1. 導入先のリポジトリに、フックのスクリプトを置きます。

   ```bash
   mkdir -p .codex/hooks
   cp <このツールのリポジトリ>/docs/examples/require-cc-sdd-agent-codex.mjs .codex/hooks/
   ```

2. 導入先の `.codex/hooks.json` に、次を足します（既にあれば、`PreToolUse` の配列に 1 件を追加します）。同じ内容が [examples/codex-hooks.json](examples/codex-hooks.json) にあります。

   ```json
   {
     "hooks": {
       "PreToolUse": [
         {
           "hooks": [
             { "type": "command", "command": "node \"$(git rev-parse --show-toplevel)/.codex/hooks/require-cc-sdd-agent-codex.mjs\"", "timeout": 10 }
           ]
         }
       ]
     }
   }
   ```

3. **プロジェクトの信頼と、フックの承認が必要です。** Codex を対話で起動し、承認を求められたら許可してください（`codex exec` は未承認のフックを黙って飛ばします）。cc-sdd-bootstrap は、承認を書き込みません。
4. `.codex/hooks/` と `.codex/hooks.json` を、チームで共有するならコミットします。cc-sdd-bootstrap の `.gitignore` は、これらを除外しません（除外するのは `.codex/agents/cc_sdd_*.toml` と `.codex/config.toml` だけです）。

確認の方法（任意）:

```text
子エージェントを 1 つ起動して。agent_type は worker、依頼内容は「1+1 を答える」。
```

## 外す方法

登録した `PreToolUse` の項目と、`.claude/hooks/require-cc-sdd-agent.mjs` を削除します。cc-sdd-bootstrap の再実行は、これらに触れません。
