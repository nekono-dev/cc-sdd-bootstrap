// 共有の定数と配置する内容をまとめる。
// 役割定義は lib/agent-definitions.mjs の静的な定義を使う（設定や指揮役のモデルには依らない）。
import { renderDefinitions } from "./agent-definitions.mjs";

export const DEPLOY_DIR = ".agent-hooks/cc-sdd-bootstrap";
export const OWNED_MARKER = "/.agent-hooks/cc-sdd-bootstrap/";
export const CONFIG_PATH = ".cc-sdd-bootstrap.json";
export const CLAUDE_SETTINGS_PATH = ".claude/settings.json";
export const CODEX_HOOKS_PATH = ".codex/hooks.json";
export const AGENT_DOCS = { claude: "CLAUDE.md", codex: "AGENTS.md" };
export const AGENT_SECTION_FILES = {
  claude: `${DEPLOY_DIR}/agent-section-claude.md`,
  codex: `${DEPLOY_DIR}/agent-section-codex.md`,
};

// 区画の節の組み立て。両ツールの本文は、ツールごとの差（skill の呼び方・置き場・--from の値・起動の欄）だけを変えて、同じ関数から作る
const TOOL_SETTINGS = {
  claude: {
    from: "claude",
    sigil: "/",
    skillDir: ".claude/skills",
    // 実装は委任しない。調査・レビュー・デバッグは、先に委任のコマンドを試し、終了コードが 0 以外のときだけ静的な定義を使う（フックがそれ以外を拒否する）
    launch: [
      "- Implementation (Claude): use the Agent tool with `subagent_type` `cc-sdd-implement-haiku` for implementation and fixes. Do not delegate implementation to another provider.",
      `- Investigation, review, and debugging (Claude): first run \`node ${DEPLOY_DIR}/delegate.mjs --from claude --role <investigate|review|debug> --instructions <file>\`. Only if it exits with a non-zero code, use the Agent tool with \`subagent_type\` \`cc-sdd-investigate-haiku\`, \`cc-sdd-review-sonnet\`, or \`cc-sdd-debug-sonnet\`. A hook rejects these launches until the delegation has been tried.`,
    ].join("\n"),
  },
  codex: {
    from: "codex",
    sigil: "$",
    skillDir: ".agents/skills",
    launch: "- Launch (Codex): use `cc_sdd_implement` as `agent_type` for implementation and fixes and set `fork_turns` to `none`; if the other provider is unavailable, do investigation, review, and debugging yourself.",
  },
};

/**
 * 区画の 3 つの節（英語）を、ツールごとに組み立てる。
 * @param {"claude" | "codex"} tool
 * @returns {Record<string, string>} 節の id → 本文
 */
function agentSectionTexts(tool) {
  const { from, sigil, skillDir, launch } = TOOL_SETTINGS[tool];
  const delegate = `node ${DEPLOY_DIR}/delegate.mjs`;
  return {
    "bootstrap-intro": "Before starting work, read the project rules in `.kiro/steering/` (`product.md`, `tech.md`, `structure.md`, and any project documents).",
    "kiro-skills": [
      `Skills that are not in the skill list: read \`${skillDir}/<name>/SKILL.md\` directly and follow its steps to the end. If the file cannot be found, check the install and retry. Do not proceed with development until the file is readable.`,
      `Request type to skill: new feature ideas and splitting: \`${sigil}kiro-discovery\`; progress check: \`${sigil}kiro-spec-status\`; gap with existing code: \`${sigil}kiro-validate-gap\`; design review: \`${sigil}kiro-validate-design\`; final check after implementation: \`${sigil}kiro-validate-impl\`; steering upkeep: \`${sigil}kiro-steering\`; before claiming completion: \`${sigil}kiro-verify-completion\`.`,
    ].join("\n\n"),
    "subagent-delegation": [
      "Subagents exist to save orchestrator tokens. Always launch them through a cc-sdd definition; never launch one without naming it.",
      launch,
      // Codex 用だけ、独立した「別の提供元を先に」の段落を出す（Claude 用は起動の箇条に吸収済み）
      ...(from === "codex" ? [`Investigation, review, and debugging: use the other provider first when it is available: \`${delegate} --from ${from} --role <investigate|review|debug> --instructions <file>\`.`] : []),
      "Put instruction files in `~/.cache/cc-sdd-bootstrap-scratch/` (not in the repository or `/tmp`).",
      "Run write-capable subagents one at a time.",
      "Subagents do not reliably read CLAUDE.md or AGENTS.md: state the scope, the rules, the forbidden operations, and the output format in the instruction file.",
    ].join("\n\n"),
  };
}

const AGENT_SECTION_IDS = ["bootstrap-intro", "kiro-skills", "subagent-delegation"];
const agentSectionsByTool = { claude: agentSectionTexts("claude"), codex: agentSectionTexts("codex") };

/** @type {{ hooks: object[], gitignore: string[], agentSections: object[], generated: object[], files: {path:string}[] }} */
export const catalog = {
  hooks: [
    { tools: ["claude"], event: "SessionStart", script: "install-cc-sdd.mjs", args: ["session-start", "--tool", "claude"], timeout: 30 },
    { tools: ["codex"], event: "SessionStart", script: "install-cc-sdd.mjs", args: ["session-start", "--tool", "codex"], timeout: 30 },
    { tools: ["claude"], event: "UserPromptSubmit", script: "install-cc-sdd.mjs", args: ["user-prompt-submit", "--tool", "claude"], timeout: 600 },
    { tools: ["codex"], event: "UserPromptSubmit", script: "install-cc-sdd.mjs", args: ["user-prompt-submit", "--tool", "codex"], timeout: 600 },
    ...["claude", "codex"].flatMap((tool) => [
      { tools: [tool], event: "SessionStart", script: "kiro-gate.mjs", args: ["session-start", "--tool", tool], timeout: 10 },
      { tools: [tool], event: "UserPromptSubmit", script: "kiro-gate.mjs", args: ["user-prompt-submit", "--tool", tool], timeout: 10 },
      { tools: [tool], event: "PreToolUse", script: "kiro-gate.mjs", args: ["pre-tool-use", "--tool", tool], timeout: 10 },
      { tools: [tool], event: "PostToolUse", script: "kiro-gate.mjs", args: ["post-tool-use", "--tool", tool], timeout: 10 },
      { tools: [tool], event: "Stop", script: "kiro-gate.mjs", args: ["stop", "--tool", tool], timeout: 10 },
    ]),
    // セッション開始の版の案内（1.6）。SessionStart にだけ登録し、止める出力は持たない
    ...["claude", "codex"].map((tool) => (
      { tools: [tool], event: "SessionStart", script: "freshness.mjs", args: ["session-start", "--tool", tool], timeout: 10 }
    )),
    // 委任の関門（4.2・7.1・5.2）。Claude の Agent・Task の起動と、起動済みの担当への再開（SendMessage）の前に判定し、
    // 起動の後に担当の識別子を記録する。Codex には登録しない
    { tools: ["claude"], event: "PreToolUse", matcher: "Agent|Task|SendMessage", script: "delegate-gate.mjs", args: ["pre-tool-use", "--tool", "claude"], timeout: 10 },
    { tools: ["claude"], event: "PostToolUse", matcher: "Agent|Task", script: "delegate-gate.mjs", args: ["post-tool-use", "--tool", "claude"], timeout: 10 },
  ],
  gitignore: [
    ".claude/skills/kiro-*/",
    ".agents/skills/kiro-*/",
    ".kiro/settings/",
    "/CLAUDE.md",
    "/AGENTS.md",
    "/.cache/",
  ],
  agentSections: AGENT_SECTION_IDS.map((id) => ({ id, claude: agentSectionsByTool.claude[id], codex: agentSectionsByTool.codex[id] })),
  generated: [
    {
      id: "subagent-definitions",
      owns: [".claude/agents/cc-sdd-*.md", ".codex/agents/cc_sdd_*.toml"],
      render: () => renderDefinitions(),
    },
  ],
  files: [
    { path: `${DEPLOY_DIR}/install-cc-sdd.mjs` },
    { path: `${DEPLOY_DIR}/install-rules.mjs` },
    { path: `${DEPLOY_DIR}/config-schema.mjs` },
    { path: `${DEPLOY_DIR}/kiro-gate.mjs` },
    { path: `${DEPLOY_DIR}/kiro-gate-rules.mjs` },
    { path: `${DEPLOY_DIR}/delegate.mjs` },
    { path: `${DEPLOY_DIR}/codex-trust.mjs` },
    { path: `${DEPLOY_DIR}/codex-trust-rules.mjs` },
    { path: `${DEPLOY_DIR}/stop-notice-rules.mjs` },
    { path: `${DEPLOY_DIR}/freshness.mjs` },
    { path: `${DEPLOY_DIR}/freshness-rules.mjs` },
    { path: `${DEPLOY_DIR}/delegate-gate.mjs` },
    { path: `${DEPLOY_DIR}/delegate-gate-rules.mjs` },
  ],
};
