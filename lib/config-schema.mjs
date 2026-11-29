// 設定の項目定義の公開。配置物の基本の項目（.agent-hooks/cc-sdd-bootstrap/config-schema.mjs）を
// そのまま configFields として公開する。不要になった旧い項目（workflow・subagents）は持たない。
import { configFields as baseFields } from "../.agent-hooks/cc-sdd-bootstrap/config-schema.mjs";

export { CONFIG_FORMAT, formatProblem } from "../.agent-hooks/cc-sdd-bootstrap/config-schema.mjs";

/**
 * 導入コマンドが検査・補完する設定の項目の一覧。
 * @type {import("../.agent-hooks/cc-sdd-bootstrap/config-schema.mjs").ConfigField[]}
 */
export const configFields = baseFields;

/**
 * 不要になった設定のキー。設定に残っていても検査・補完・書き換えはせず、更新の表示で案内だけする。
 * @type {string[]}
 */
export const OBSOLETE_CONFIG_KEYS = ["workflow", "subagents"];
