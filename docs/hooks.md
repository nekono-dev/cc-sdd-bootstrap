# 子の起動を止めるフック

cc-sdd-bootstrap は、導入時に、役割別の定義（Claude は `cc-sdd-<役割>`、Codex は `cc_sdd_<役割>`）**以外の子の起動を拒否する**フックを登録します（既定でオン）。
SKILL.md の文章だけだと、指揮役（会話を進める側）が子を使わずに作業したり、別の子を起動したりする余地が残るため、仕組みとして止めます。

> セッション開始のフック（インストーラの呼び出し）とは別のものです。そちらは [README](../README.md) の「clone した先でも、セッション開始で導入される」を見てください。

## 入れるもの

| 置き場 | 内容 | git |
|---|---|---|
| `.cc-sdd-bootstrap/require-cc-sdd-agent.mjs` | フックのスクリプト（Claude・Codex 共通。依存なしの Node） | コミット対象 |
| `.claude/settings.json` | `PreToolUse`（matcher は `Agent\|Task`）に 1 件を、先頭へ差し込む | コミット対象 |
| `.codex/hooks.json` | `PreToolUse` に 1 件を、先頭へ差し込む | コミット対象 |

既存のフックは消えません。再導入しても増えません。

## 動作

- **Claude Code**: `Agent` / `Task` ツールの `subagent_type` が `cc-sdd-<役割>` でなければ、その子の起動を拒否します（動作確認済み）。
- **Codex**: ツール名が `spawn_agent` を含む呼び出しの `agent_type` が `cc_sdd_<役割>` でなければ、拒否します（実機で確認済み）。
- 拒否されると、理由が指揮役に返ります。指揮役は、役割別の定義で起動し直すか、拒否を報告して止まります。
- 役割は `implement / investigate / review / debug / author` の 5 つです。
- 入力が読めないときなど、フック自身の不具合では止めず、通します。

注意: **利用者自身の子や、組み込みの子（`Explore` など）も拒否されます。** 使いたいものは、次の例外に足してください。

## 設定

`.cc-sdd-bootstrap/settings.json` の `hooks` で決めます。

```json
{
  "hooks": {
    "agentGuard": true,
    "allowAgents": ["Explore", "my-agent"]
  }
}
```

| 項目 | 内容 |
|---|---|
| `agentGuard` | 導入時にこのフックを入れるか。既定は `true`。コマンドラインでは `--agent-guard` / `--no-agent-guard` で切り替え、選択は設定に残る |
| `allowAgents` | 拒否しない子の名前（Claude の `subagent_type`、Codex の `agent_type`）の一覧。スクリプトが、実行のたびに読む（再導入は不要） |

## 外したいとき

- `--no-agent-guard` で再導入すると、**新しくは入れなくなります**が、以前に入れたものは取り除きません。
- すでに入っているものを外すには、次を手作業で消します。
  - `.claude/settings.json` と `.codex/hooks.json` の、`require-cc-sdd-agent.mjs` を呼ぶ項目
  - `.cc-sdd-bootstrap/require-cc-sdd-agent.mjs`
- 一時的に止めたいだけなら、`allowAgents` に必要な名前を足すほうが簡単です。

## Codex の注意

Codex のフックは、プロジェクトの信頼と、人による承認（対話画面で許可）が要ります。`codex exec` は、未承認のフックを黙って飛ばします。本ツールは、承認を書き込みません。

実機で分かったこと:

- 子の起動のツール名は `collaborationspawn_agent`、子の種類は `tool_input.agent_type` に入ります。
- 子の起動への指示文（`message`）は暗号化されていて、フックでは読めません。
- 待ち受け（`wait_agent`）や、子の中で実行されるツール（`Bash` など）も、同じフックを通ります。スクリプトは、子の起動だけを対象にします。
