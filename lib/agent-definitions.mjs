// 静的なエージェント定義（Claude Code 4 つ・Codex 1 つ）の内容を返す純粋な部品。
// 設定や指揮役のモデルを読まず、ファイルも読み書きしない。どの呼び出しでも同じ内容を返す。
// 導入コマンドが catalog.generated から呼ぶ。

/** Claude Code の定義 1 つ分の固定の値 */
const CLAUDE_DEFINITIONS = [
  {
    name: "cc-sdd-implement-haiku",
    description: "cc-sdd の実装・修正の役割（Haiku）。",
    model: "haiku",
    effort: "high",
    tools: null,
    body: "割り当てられた作業の範囲だけを実装・修正し、結果と確認の内容を簡潔に報告してください。必要な編集とテストの実行ができます。作業の範囲を超えて変更しないでください。",
  },
  {
    name: "cc-sdd-investigate-haiku",
    description: "cc-sdd の調査の役割（Haiku）。読み取り専用。",
    model: "haiku",
    effort: "high",
    tools: "Read, Grep, Glob",
    body: "指示された事柄を調べ、分かったことと根拠を簡潔に報告してください。読み取り専用で作業し、ファイルは変更しません。",
  },
  {
    name: "cc-sdd-review-sonnet",
    description: "cc-sdd のレビューの役割（Sonnet）。読み取り専用。",
    model: "sonnet",
    effort: "medium",
    tools: "Read, Grep, Glob",
    body: "変更を点検し、問題点と根拠を簡潔に報告してください。読み取り専用で作業し、ファイルは変更しません。",
  },
  {
    name: "cc-sdd-debug-sonnet",
    description: "cc-sdd のデバッグの原因調査の役割（Sonnet）。読み取り専用。",
    model: "sonnet",
    effort: "medium",
    tools: "Read, Grep, Glob",
    body: "不具合の原因を突き止め、原因と根拠を簡潔に報告してください。読み取り専用で作業し、ファイルは変更しません。",
  },
];

/** Codex の定義（実装だけ。モデルと推論量は起動時に指定するので書かない） */
const CODEX_DEFINITION = {
  name: "cc_sdd_implement",
  description: "cc-sdd の実装・修正の役割。",
  instructions: "割り当てられた作業の範囲だけを実装・修正し、結果と確認の内容を簡潔に報告してください。必要な編集とテストの実行ができます。作業の範囲を超えて変更しないでください。",
};

/** Claude Code の定義 1 つ（frontmatter と短い指示）。値は JSON の二重引用の文字列で書く */
function claudeFile(def) {
  const lines = [
    "---",
    `name: ${def.name}`,
    `description: ${JSON.stringify(def.description)}`,
    `model: ${JSON.stringify(def.model)}`,
    `effort: ${def.effort}`,
  ];
  if (def.tools !== null) lines.push(`tools: ${def.tools}`);
  lines.push("---", "", def.body, "");
  return { path: `.claude/agents/${def.name}.md`, content: lines.join("\n") };
}

/** Codex の定義 1 つ（toml）。値は JSON の二重引用の文字列で書く */
function codexFile(def) {
  const content = [
    `name = ${JSON.stringify(def.name)}`,
    `description = ${JSON.stringify(def.description)}`,
    `developer_instructions = ${JSON.stringify(def.instructions)}`,
    "",
  ].join("\n");
  return { path: `.codex/agents/${def.name}.toml`, content };
}

/**
 * 静的なエージェント定義の内容を作る。引数は取らず、どの呼び出しでも同じ内容を返す。
 * @returns {{ files: { path: string, content: string }[] }}
 */
export function renderDefinitions() {
  return {
    files: [
      ...CLAUDE_DEFINITIONS.map(claudeFile),
      codexFile(CODEX_DEFINITION),
    ],
  };
}
