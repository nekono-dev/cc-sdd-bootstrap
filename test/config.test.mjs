// 設定処理の単体試験
import { test } from "node:test";
import assert from "node:assert/strict";
import { configFields } from "../lib/config-schema.mjs";
import {
  parseConfig,
  validateConfig,
  fillDefaults,
  serializeConfig,
} from "../lib/config.mjs";

test("設定処理: 不要になった workflow の値は検査せず、補完の対象にもしない", () => {
  const parsed = parseConfig('{"format":1,"workflow":{"branchGate":false,"baseBranches":"main,,develop"}}');
  assert.equal(validateConfig(parsed.config, configFields), null);
  const filled = fillDefaults(parsed.config, configFields);
  // 値は保ち、項目定義の無いキーを補わない（案内は計画の通知で出す）
  assert.deepEqual(filled.config.workflow, { branchGate: false, baseBranches: "main,,develop" });
  assert.ok(!filled.filled.some((path) => path.startsWith("workflow")));
});

test("設定処理: format だけを必須にし、欠けた項目を補う", () => {
  const parsed = parseConfig('{"format":1,"extra":{"keep":true},"ccSdd":{"version":"3.2.0"}}');
  assert.equal(parsed.ok, true);
  assert.equal(validateConfig(parsed.config, configFields), null);
  const filled = fillDefaults(parsed.config, configFields);
  assert.deepEqual(filled.filled, [
    "ccSdd.lang",
    "codex.trustHooks",
  ]);
  assert.equal(filled.config.ccSdd.version, "3.2.0");
  assert.deepEqual(filled.config.extra, { keep: true });
  assert.equal(serializeConfig(filled.config).endsWith("\n"), true);
});

test("設定処理: 不正値と format 欠落をファイル・項目・理由つきで返す", () => {
  const invalid = parseConfig('{"format":1,"ccSdd":{"version":"bad"}}');
  const error = validateConfig(invalid.config, configFields, "project.json");
  assert.equal(error.code, "CONFIG_INVALID");
  assert.equal(error.file, "project.json");
  assert.match(error.messages[0], /^ccSdd\.version: /);

  const missing = parseConfig("{}");
  const formatError = validateConfig(missing.config, configFields);
  assert.equal(formatError.code, "CONFIG_INVALID");
  assert.match(formatError.file, /\.cc-sdd-bootstrap\.json/);
  assert.match(formatError.messages[0], /^format: /);
});

test("設定処理: 読めない文字列のエラーにファイル名を付ける", () => {
  const result = parseConfig("{", "project.json");
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "CONFIG_UNREADABLE");
  assert.equal(result.error.file, "project.json");
  assert.match(result.error.messages[0], /理由|JSON/);
});

test("設定処理: 不要になった subagents の不正値は検査しない（値は保つ）", () => {
  const bad = parseConfig('{"format":1,"subagents":{"maxModel":{"claude":"fable"}},"workflow":123}');
  assert.equal(validateConfig(bad.config, configFields), null);
  const filled = fillDefaults(bad.config, configFields);
  assert.deepEqual(filled.config.subagents, { maxModel: { claude: "fable" } });
  assert.equal(filled.config.workflow, 123);
  // 旧項目（codex・models）も誤りにしない。codex.trustHooks の既定値だけが補われる
  const old = parseConfig('{"format":1,"codex":{"enabled":true},"models":{"x":1}}');
  assert.equal(validateConfig(old.config, configFields), null);
  const oldFilled = fillDefaults(old.config, configFields);
  assert.deepEqual(oldFilled.config.codex, { enabled: true, trustHooks: true });
  assert.deepEqual(oldFilled.config.models, { x: 1 });
});
