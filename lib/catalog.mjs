// 共有の定数と配置する内容をまとめる。
// 設定から作る役割定義は、配置物 subagent-roles.mjs の renderDefinitions を読み込んで使う（依存の向きの例外）。
import { renderDefinitions } from "../.agent-hooks/cc-sdd-bootstrap/subagent-roles.mjs";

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
export const AGENT_SECTION_MARKERS = {
  begin: "<!-- cc-sdd-bootstrap:begin（この区画は cc-sdd の導入のたびに書き足される。編集しない） -->",
  end: "<!-- cc-sdd-bootstrap:end -->",
};

// 区画の節の組み立て。両ツールの本文は、ツールごとの差（skill の呼び方・置き場・--from の値・起動の欄）だけを変えて、同じ関数から作る
const TOOL_SETTINGS = {
  claude: {
    from: "claude",
    sigil: "/",
    skillDir: ".claude/skills",
    launch: "- Launch (Claude): pass the resolved name as `subagent_type`.",
  },
  codex: {
    from: "codex",
    sigil: "$",
    skillDir: ".agents/skills",
    launch: "- Launch (Codex): use `cc_sdd_implement` as `agent_type`, pass the resolved name as `model` and the effort as `reasoning_effort`, and set `fork_turns` to `none`.",
  },
};

// 役割表（指揮役の格ごとの既定のモデル）。両ツールで同じ内容
const DELEGATION_TABLE = [
  "| Orchestrator | Implement / fix | Review / debug | Investigate |",
  "|---|---|---|---|",
  "| Haiku (1) | orchestrator itself | Luna | Luna |",
  "| Sonnet (2) | Haiku | Terra | Luna |",
  "| Opus (3) | Sonnet | Sol | Luna |",
  "| Fable (4) | Opus | Sol | Terra |",
  "| Luna (1) | orchestrator itself | Haiku | Haiku |",
  "| Terra (2) | Luna | Sonnet | Haiku |",
  "| Sol (3) | Terra | Opus | Haiku |",
  "| Astra (4) | Sol | Opus | Sonnet |",
].join("\n");

/**
 * 区画の 3 つの節（英語）を、ツールごとに組み立てる。
 * @param {"claude" | "codex"} tool
 * @returns {Record<string, string>} 節の id → 本文
 */
function agentSectionTexts(tool) {
  const { from, sigil, skillDir, launch } = TOOL_SETTINGS[tool];
  const delegate = `node ${DEPLOY_DIR}/delegate.mjs`;
  return {
    "bootstrap-intro": [
      "This section is written by cc-sdd-bootstrap installs. Do not edit it directly.",
      `Do not edit \`${DEPLOY_DIR}/\` directly either. Change it by running the install command again, and review the changes with git.`,
      "Before starting work, read the project rules in `.kiro/steering/` (`product.md`, `tech.md`, `structure.md`, and any project documents).",
    ].join("\n\n"),
    "kiro-skills": [
      `Skills that are not in the skill list: read \`${skillDir}/<name>/SKILL.md\` directly and follow its steps to the end. If the file cannot be found, check the install and retry. Do not proceed with development until the file is readable.`,
      `Request type to skill: new feature ideas and splitting: \`${sigil}kiro-discovery\`; progress check: \`${sigil}kiro-spec-status\`; gap with existing code: \`${sigil}kiro-validate-gap\`; design review: \`${sigil}kiro-validate-design\`; final check after implementation: \`${sigil}kiro-validate-impl\`; steering upkeep: \`${sigil}kiro-steering\`; before claiming completion: \`${sigil}kiro-verify-completion\`.`,
    ].join("\n\n"),
    "subagent-delegation": [
      "Delegation to subagents (other models that the orchestrator hands work to). The tier in parentheses is model strength; a larger number is higher. Tier 4 is never used for subagents, and each role is capped at `subagents.maxModel.<provider>` (default tier 3).",
      DELEGATION_TABLE,
      "Implementation uses the same provider one tier below the orchestrator (the orchestrator itself at the lowest tier). Review and debug root-cause work use the other provider, at or below the orchestrator's tier. Investigation uses the other provider, two tiers below the orchestrator (lowest tier 1).",
      `Before each launch, get the name with the current model. Set \`--role\` to the work's role (\`implement\`, \`review\`, \`debug\`, or \`investigate\`); the example uses \`implement\`: \`${delegate} --resolve-model --from ${from} --role implement --orchestrator-model <your model>\`. The output is one line: \`<name> <effort>\`.`,
      launch,
      `For the other provider, use \`--role review\`, \`--role debug\`, or \`--role investigate\` with \`--instructions <file>\`, for example: \`${delegate} --from ${from} --role review --orchestrator-model <your model> --instructions <file>\`.`,
      "Put instruction files in `~/.cache/cc-sdd-bootstrap-scratch/` (not in the repository or `/tmp`). Each file states the scope, required rules, forbidden operations, and output format. Do not rely on the subagent reading CLAUDE.md or AGENTS.md.",
      "Run write-capable subagents one at a time, and do not run read-only subagents while one is writing.",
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
    ...["claude", "codex"].flatMap((tool) => [
      { tools: [tool], event: "UserPromptSubmit", script: "work-branch-gate.mjs", args: ["user-prompt-submit", "--tool", tool], timeout: 10 },
      { tools: [tool], event: "PreToolUse", script: "work-branch-gate.mjs", args: ["pre-tool-use", "--tool", tool], timeout: 10 },
      { tools: [tool], event: "Stop", script: "work-branch-gate.mjs", args: ["stop", "--tool", tool], timeout: 15 },
    ]),
    ...["claude", "codex"].map((tool) => (
      { tools: [tool], event: "UserPromptSubmit", script: "feasibility-gate.mjs", args: ["user-prompt-submit", "--tool", tool], timeout: 10 }
    )),
    { tools: ["claude"], event: "PreToolUse", matcher: "Agent", script: "subagent-check.mjs", args: ["pre-tool-use", "--tool", "claude"], timeout: 10 },
    { tools: ["codex"], event: "PreToolUse", script: "subagent-check.mjs", args: ["pre-tool-use", "--tool", "codex"], timeout: 10 },
    // セッション開始の版の案内（1.6）。SessionStart にだけ登録し、止める出力は持たない
    ...["claude", "codex"].map((tool) => (
      { tools: [tool], event: "SessionStart", script: "freshness.mjs", args: ["session-start", "--tool", tool], timeout: 10 }
    )),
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
      render: (config) => renderDefinitions(config.subagents ?? {}),
    },
  ],
  files: [
    { path: `${DEPLOY_DIR}/install-cc-sdd.mjs` },
    { path: `${DEPLOY_DIR}/install-rules.mjs` },
    { path: `${DEPLOY_DIR}/config-schema.mjs` },
    { path: `${DEPLOY_DIR}/subagent-roles.mjs` },
    { path: `${DEPLOY_DIR}/kiro-gate.mjs` },
    { path: `${DEPLOY_DIR}/kiro-gate-rules.mjs` },
    { path: `${DEPLOY_DIR}/subagent-check.mjs` },
    { path: `${DEPLOY_DIR}/delegate.mjs` },
    { path: `${DEPLOY_DIR}/codex-trust.mjs` },
    { path: `${DEPLOY_DIR}/codex-trust-rules.mjs` },
    { path: `${DEPLOY_DIR}/work-branch-gate.mjs` },
    { path: `${DEPLOY_DIR}/work-branch-gate-rules.mjs` },
    { path: `${DEPLOY_DIR}/feasibility-gate.mjs` },
    { path: `${DEPLOY_DIR}/feasibility-gate-rules.mjs` },
    { path: `${DEPLOY_DIR}/stop-notice-rules.mjs` },
    { path: `${DEPLOY_DIR}/freshness.mjs` },
    { path: `${DEPLOY_DIR}/freshness-rules.mjs` },
  ],
};
