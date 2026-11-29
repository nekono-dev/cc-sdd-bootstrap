import { test } from "node:test";
import assert from "node:assert/strict";
import { renderDefinitions } from "../lib/agent-definitions.mjs";

// 静的なエージェント定義（要件 3）の内容を確かめるテスト。

const CLAUDE_PATHS = [
  ".claude/agents/cc-sdd-implement-haiku.md",
  ".claude/agents/cc-sdd-investigate-haiku.md",
  ".claude/agents/cc-sdd-review-sonnet.md",
  ".claude/agents/cc-sdd-debug-sonnet.md",
];
const CODEX_PATH = ".codex/agents/cc_sdd_implement.toml";

/** ファイルの内容を path で引く */
function fileOf(result, path) {
  const f = result.files.find((x) => x.path === path);
  assert.ok(f, `定義 ${path} が見つかりません`);
  return f.content;
}

/** frontmatter（先頭の --- から次の --- まで）の行を key: value の表にする */
function frontmatterOf(content) {
  const lines = content.split("\n");
  assert.equal(lines[0], "---", "frontmatter は --- で始まること");
  const end = lines.indexOf("---", 1);
  assert.ok(end > 0, "frontmatter は --- で閉じること");
  const map = {};
  for (const line of lines.slice(1, end)) {
    const i = line.indexOf(": ");
    map[line.slice(0, i)] = line.slice(i + 2);
  }
  return map;
}

/** frontmatter の後ろ（本文） */
function bodyOf(content) {
  const lines = content.split("\n");
  return lines.slice(lines.indexOf("---", 1) + 1).join("\n");
}

test("5 つの定義（Claude Code 4 つ・Codex 1 つ）を返す", () => {
  const result = renderDefinitions();
  const paths = result.files.map((f) => f.path).sort();
  assert.deepEqual(paths, [...CLAUDE_PATHS, CODEX_PATH].sort());
});

test("戻り値は files だけを持ち、notices は返さない", () => {
  const result = renderDefinitions();
  assert.deepEqual(Object.keys(result), ["files"]);
});

test("実装の定義は格 1（haiku）・推論量 high で、tools 行が無い（編集可）", () => {
  const fm = frontmatterOf(fileOf(renderDefinitions(), ".claude/agents/cc-sdd-implement-haiku.md"));
  assert.equal(fm.name, "cc-sdd-implement-haiku");
  assert.equal(fm.model, '"haiku"');
  assert.equal(fm.effort, "high");
  assert.equal(fm.tools, undefined);
});

test("調査の定義は格 1（haiku）・推論量 high で、読み取り専用の tools を持つ", () => {
  const fm = frontmatterOf(fileOf(renderDefinitions(), ".claude/agents/cc-sdd-investigate-haiku.md"));
  assert.equal(fm.name, "cc-sdd-investigate-haiku");
  assert.equal(fm.model, '"haiku"');
  assert.equal(fm.effort, "high");
  assert.equal(fm.tools, "Read, Grep, Glob");
});

test("レビューの定義は格 2（sonnet）・推論量 medium で、読み取り専用の tools を持つ", () => {
  const fm = frontmatterOf(fileOf(renderDefinitions(), ".claude/agents/cc-sdd-review-sonnet.md"));
  assert.equal(fm.name, "cc-sdd-review-sonnet");
  assert.equal(fm.model, '"sonnet"');
  assert.equal(fm.effort, "medium");
  assert.equal(fm.tools, "Read, Grep, Glob");
});

test("デバッグの定義は格 2（sonnet）・推論量 medium で、読み取り専用の tools を持つ", () => {
  const fm = frontmatterOf(fileOf(renderDefinitions(), ".claude/agents/cc-sdd-debug-sonnet.md"));
  assert.equal(fm.name, "cc-sdd-debug-sonnet");
  assert.equal(fm.model, '"sonnet"');
  assert.equal(fm.effort, "medium");
  assert.equal(fm.tools, "Read, Grep, Glob");
});

test("Claude Code の定義は description と model を JSON の二重引用の文字列で書く", () => {
  for (const path of CLAUDE_PATHS) {
    const fm = frontmatterOf(fileOf(renderDefinitions(), path));
    assert.match(fm.description, /^".*"$/, `${path} の description`);
    assert.doesNotThrow(() => JSON.parse(fm.description), `${path} の description は JSON 文字列`);
    assert.doesNotThrow(() => JSON.parse(fm.model), `${path} の model は JSON 文字列`);
  }
});

test("説明文は指揮役のモデルに言及せず、役割だけを述べる", () => {
  for (const path of CLAUDE_PATHS) {
    const fm = frontmatterOf(fileOf(renderDefinitions(), path));
    assert.doesNotMatch(fm.description, /指揮役/, `${path} の description`);
  }
});

test("本文は指示の文で、編集可の定義は編集を、読み取り専用の定義は読み取り専用を述べる", () => {
  const result = renderDefinitions();
  assert.match(bodyOf(fileOf(result, ".claude/agents/cc-sdd-implement-haiku.md")), /必要な編集とテストの実行ができます/);
  for (const path of CLAUDE_PATHS.slice(1)) {
    assert.match(bodyOf(fileOf(result, path)), /読み取り専用で作業し、ファイルは変更しません/, path);
  }
});

test("Codex の定義は name・description・developer_instructions だけを持つ", () => {
  const toml = fileOf(renderDefinitions(), CODEX_PATH);
  assert.match(toml, /^name = "cc_sdd_implement"$/m);
  assert.match(toml, /^description = ".+"$/m);
  assert.match(toml, /^developer_instructions = ".+"$/m);
});

test("Codex の定義にモデルも推論量も書かない", () => {
  const toml = fileOf(renderDefinitions(), CODEX_PATH);
  assert.doesNotMatch(toml, /^\s*model\s*=/m);
  assert.doesNotMatch(toml, /reasoning/);
  assert.doesNotMatch(toml, /effort/);
});

test("引数を渡しても同じ内容になる（設定・指揮役のモデルに依らない）", () => {
  const plain = renderDefinitions();
  assert.deepEqual(renderDefinitions({ subagents: {} }), plain);
  assert.deepEqual(
    renderDefinitions({ roles: { claude: { implement: { model: "opus", effort: "max" } } } }),
    plain,
  );
});

test("複数回の呼び出しで同じ内容になる", () => {
  assert.deepEqual(renderDefinitions(), renderDefinitions());
});
