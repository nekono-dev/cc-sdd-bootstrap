import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  WINDOW_MS,
  roleOf,
  parseRecords,
  serializeRecords,
  recordResult,
  decideLaunch,
  messageDeny,
  parseAgent,
  serializeAgent,
  planPrune,
  agentTime,
  agentsDir,
  agentFile,
  isAgentId,
  AGENT_TTL_MS,
  recordPath,
} from "../.agent-hooks/cc-sdd-bootstrap/delegate-gate-rules.mjs";

// 比較用に、null プロトタイプのオブジェクトを通常のオブジェクトへ写す
const plain = (value) => JSON.parse(JSON.stringify(value));

const NOW = 1_000_000_000_000;

// 現在時刻 NOW を渡す parseRecords の補助（未来の時刻の検査に必要）
const parse = (text) => parseRecords(text, NOW);

// 指揮役 from の、役割 role の記録 1 件を持つ記録を作る
const withRecord = (from, role, at, code) => {
  const records = Object.create(null);
  records[from] = Object.create(null);
  records[from][role] = { at, code };
  return records;
};

test("期限は 30 分（ミリ秒）", () => {
  assert.equal(WINDOW_MS, 30 * 60 * 1000);
});

test("静的な定義の名前から役割を返す（3 つの役割と系統の違い）", () => {
  assert.equal(roleOf("cc-sdd-investigate-haiku"), "investigate");
  assert.equal(roleOf("cc-sdd-review-sonnet"), "review");
  assert.equal(roleOf("cc-sdd-debug-sonnet"), "debug");
  assert.equal(roleOf("cc-sdd-review-opus"), "review");
  assert.equal(roleOf("cc-sdd-investigate-x1"), "investigate");
});

test("実装の定義・他の名前・系統の無い名前・大文字は対象にしない", () => {
  assert.equal(roleOf("cc-sdd-implement-haiku"), null);
  assert.equal(roleOf("cc-sdd-review-"), null);
  assert.equal(roleOf("cc-sdd-review"), null);
  assert.equal(roleOf("cc-sdd-review-Sonnet"), null);
  assert.equal(roleOf("cc-sdd-review-sonnet-x"), null);
  assert.equal(roleOf("Explore"), null);
  assert.equal(roleOf("general-purpose"), null);
});

test("文字列でない値は対象にしない", () => {
  for (const value of [undefined, null, 123, {}, ["cc-sdd-review-sonnet"]]) {
    assert.equal(roleOf(value), null);
  }
});

test("記録が無い（null・空）なら委任を先にとして拒否する", () => {
  assert.deepEqual(
    decideLaunch({ role: "review", records: null, now: NOW }),
    { allow: false, kind: "none", reason: messageDeny("review", "none") },
  );
  assert.deepEqual(
    decideLaunch({ role: "review", records: Object.create(null), now: NOW }),
    { allow: false, kind: "none", reason: messageDeny("review", "none") },
  );
});

test("別の役割の失敗の記録は無関係で、拒否する", () => {
  const records = withRecord("claude", "investigate", NOW - 1000, 2);
  assert.deepEqual(
    decideLaunch({ role: "review", records, now: NOW }),
    { allow: false, kind: "none", reason: messageDeny("review", "none") },
  );
});

test("codex の記録は無関係で、claude の起動を許可しない", () => {
  const records = withRecord("codex", "review", NOW - 1000, 2);
  assert.deepEqual(
    decideLaunch({ role: "review", records, now: NOW }),
    { allow: false, kind: "none", reason: messageDeny("review", "none") },
  );
});

test("claude の失敗の記録が 30 分以内なら許可し、何度でも許可する", () => {
  const records = withRecord("claude", "review", NOW - 60_000, 2);
  assert.deepEqual(decideLaunch({ role: "review", records, now: NOW }), { allow: true });
  assert.deepEqual(decideLaunch({ role: "review", records, now: NOW }), { allow: true });
});

test("codex の成功が claude の失敗の判定に混ざらない", () => {
  const records = withRecord("claude", "review", NOW - 60_000, 2);
  records.codex = Object.create(null);
  records.codex.review = { at: NOW - 1000, code: 0 };
  assert.deepEqual(decideLaunch({ role: "review", records, now: NOW }), { allow: true });
});

test("ちょうど 30 分前の失敗は期限内として許可する（境界）", () => {
  const records = withRecord("claude", "debug", NOW - WINDOW_MS, 1);
  assert.deepEqual(decideLaunch({ role: "debug", records, now: NOW }), { allow: true });
});

test("30 分を 1 ミリ秒超えた失敗は記録なし扱いで拒否する（境界）", () => {
  const records = withRecord("claude", "debug", NOW - WINDOW_MS - 1, 1);
  assert.deepEqual(
    decideLaunch({ role: "debug", records, now: NOW }),
    { allow: false, kind: "none", reason: messageDeny("debug", "none") },
  );
});

test("最新が成功（期限内）なら拒否し、succeeded の文面を返す", () => {
  const records = withRecord("claude", "review", NOW - 1000, 0);
  assert.deepEqual(
    decideLaunch({ role: "review", records, now: NOW }),
    { allow: false, kind: "succeeded", reason: messageDeny("review", "succeeded") },
  );
});

test("期限を過ぎた成功は記録なし扱いで拒否し、none の文面を返す", () => {
  const records = withRecord("claude", "review", NOW - WINDOW_MS - 1, 0);
  assert.deepEqual(
    decideLaunch({ role: "review", records, now: NOW }),
    { allow: false, kind: "none", reason: messageDeny("review", "none") },
  );
});

test("未来の時刻の記録は判定できないとして通す", () => {
  const records = withRecord("claude", "review", NOW + 1, 1);
  assert.deepEqual(
    decideLaunch({ role: "review", records, now: NOW }),
    { allow: true, indeterminate: true },
  );
});

test("recordResult は同じ指揮役・同じ役割の記録を置き換える", () => {
  const before = withRecord("claude", "review", 1, 1);
  const after = recordResult(before, "claude", "review", { at: 2, code: 0 });
  assert.deepEqual(plain(after.claude.review), { at: 2, code: 0 });
});

test("recordResult は他の役割・他の指揮役の記録を保つ", () => {
  const before = withRecord("claude", "investigate", 5, 2);
  before.codex = Object.create(null);
  before.codex.review = { at: 6, code: 0 };
  const after = recordResult(before, "claude", "review", { at: 7, code: 1 });
  assert.deepEqual(plain(after.claude.investigate), { at: 5, code: 2 });
  assert.deepEqual(plain(after.codex.review), { at: 6, code: 0 });
  assert.deepEqual(plain(after.claude.review), { at: 7, code: 1 });
});

test("recordResult は null の記録から始められ、引数を書き換えない", () => {
  const before = withRecord("claude", "debug", 3, 1);
  const snapshot = plain(before);
  const after = recordResult(before, "codex", "debug", { at: 4, code: 0 });
  assert.notEqual(after, before);
  assert.deepEqual(plain(before), snapshot);
  const fresh = recordResult(null, "claude", "debug", { at: 1, code: 2 });
  assert.deepEqual(plain(fresh), { claude: { debug: { at: 1, code: 2 } } });
});

test("recordResult は不正な引数で TypeError を投げる", () => {
  assert.throws(() => recordResult(null, "gemini", "review", { at: 1, code: 0 }), TypeError);
  assert.throws(() => recordResult(null, "claude", "implement", { at: 1, code: 0 }), TypeError);
  assert.throws(() => recordResult(null, "claude", undefined, { at: 1, code: 0 }), TypeError);
  assert.throws(() => recordResult(null, "claude", "review", { at: 1, code: 1.5 }), TypeError);
  assert.throws(() => recordResult(null, "claude", "review", { at: -1, code: 0 }), TypeError);
});

test("serializeRecords と parseRecords は往復で同じ記録になる", () => {
  const records = withRecord("claude", "review", 100, 2);
  records.codex = Object.create(null);
  records.codex.debug = { at: 200, code: 0 };
  const parsed = parse(serializeRecords(records));
  assert.equal(parsed.ok, true);
  assert.deepEqual(plain(parsed.records), plain(records));
});

test("serializeRecords は整形（インデント 2・末尾改行 1 つ）で版 1 を書く", () => {
  const text = serializeRecords(withRecord("claude", "review", 1, 0));
  assert.ok(text.endsWith("}\n"));
  assert.ok(!text.endsWith("\n\n"));
  assert.ok(text.includes('\n  "version": 1'));
  assert.deepEqual(JSON.parse(text), { version: 1, records: { claude: { review: { at: 1, code: 0 } } } });
});

test("parseRecords は壊れた JSON・未定義の入力を ok:false にする", () => {
  assert.deepEqual(parse("{"), { ok: false });
  assert.deepEqual(parse(""), { ok: false });
  assert.deepEqual(parse(undefined), { ok: false });
});

test("parseRecords は版が 1 でない・records がオブジェクトでないものを拒否する", () => {
  assert.deepEqual(parse('{"version":2,"records":{}}'), { ok: false });
  assert.deepEqual(parse('{"records":{}}'), { ok: false });
  assert.deepEqual(parse('{"version":1,"records":null}'), { ok: false });
  assert.deepEqual(parse('{"version":1,"records":[]}'), { ok: false });
  assert.deepEqual(parse('{"version":1,"records":"x"}'), { ok: false });
});

test("parseRecords は役割の不明・整数でない値・負の時刻を拒否する", () => {
  const wrap = (entry, role = "review") =>
    `{"version":1,"records":{"claude":{"${role}":${entry}}}}`;
  assert.deepEqual(parse(wrap('{"at":1,"code":0}', "implement")), { ok: false });
  assert.deepEqual(parse(wrap('{"at":1.5,"code":0}')), { ok: false });
  assert.deepEqual(parse(wrap('{"at":"1","code":0}')), { ok: false });
  assert.deepEqual(parse(wrap('{"at":1,"code":"0"}')), { ok: false });
  assert.deepEqual(parse(wrap('{"at":1}')), { ok: false });
  assert.deepEqual(parse(wrap('{"at":-1,"code":0}')), { ok: false });
  assert.deepEqual(parse(wrap("null")), { ok: false });
});

test("parseRecords は __proto__ を指揮役のキーとして受け入れず、汚染もしない", () => {
  const text = '{"version":1,"records":{"__proto__":{"review":{"at":1,"code":1}}}}';
  assert.deepEqual(parse(text), { ok: false });
  assert.equal({}.review, undefined);
  assert.equal(Object.prototype.review, undefined);
});

test("parseRecords は claude・codex の正しい記録に __proto__ を足すと ok:false になる", () => {
  const text = '{"version":1,"records":{"claude":{"review":{"at":1,"code":1}},"__proto__":{"review":{"at":1,"code":0}}}}';
  assert.deepEqual(parse(text), { ok: false });
  assert.equal({}.review, undefined);
});

test("parseRecords は claude・codex 以外の指揮役のキーを拒否する", () => {
  assert.deepEqual(parse('{"version":1,"records":{"gemini":{"review":{"at":1,"code":1}}}}'), { ok: false });
  assert.deepEqual(parse('{"version":1,"records":{"claude":{"review":{"at":1,"code":1}},"other":{}}}'), { ok: false });
});

test("parseRecords の成功時は null プロトタイプの records を返す", () => {
  const parsed = parse('{"version":1,"records":{"claude":{"review":{"at":1,"code":1}}}}');
  assert.equal(parsed.ok, true);
  assert.equal(Object.getPrototypeOf(parsed.records), null);
  assert.equal(parsed.records.claude.review.code, 1);
});

test("parseRecords は未来の時刻を、対象外の役割・codex の記録でも ok:false にする", () => {
  assert.deepEqual(
    parse(`{"version":1,"records":{"claude":{"investigate":{"at":${NOW + 1},"code":1}}}}`),
    { ok: false },
  );
  assert.deepEqual(
    parse(`{"version":1,"records":{"codex":{"debug":{"at":${NOW + 1},"code":1}}}}`),
    { ok: false },
  );
});

test("parseRecords は時刻がちょうど now の記録を有効とする（境界）", () => {
  const parsed = parse(`{"version":1,"records":{"claude":{"review":{"at":${NOW},"code":1}}}}`);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.records.claude.review.at, NOW);
});

test("parseRecords は now が省略・整数でないと TypeError を投げる", () => {
  const text = '{"version":1,"records":{}}';
  assert.throws(() => parseRecords(text), TypeError);
  assert.throws(() => parseRecords(text, undefined), TypeError);
  assert.throws(() => parseRecords(text, 1.5), TypeError);
  assert.throws(() => parseRecords(text, "1000"), TypeError);
});

test("messageDeny（none）は 3 行で、2 行目は委任のコマンド 1 件を示す", () => {
  const lines = messageDeny("review", "none").split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[0].includes("先に別の提供元へ委任"));
  assert.ok(lines[0].includes("起動できません"));
  assert.ok(lines[1].startsWith("node .agent-hooks/cc-sdd-bootstrap/delegate.mjs "));
  assert.equal(lines[1].split("node ").length - 1, 1);
  assert.ok(lines[1].includes("--from claude"));
  assert.ok(lines[1].includes("--role review"));
  assert.ok(lines[1].includes("--instructions"));
  assert.ok(lines[2].includes("終了コードが 0 以外"));
  assert.ok(lines[2].includes("起動できます"));
});

test("messageDeny（succeeded）は 3 行で、コマンドを再び示す", () => {
  const lines = messageDeny("debug", "succeeded").split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[0].includes("成功"));
  assert.ok(lines[0].includes("別の提供元"));
  assert.ok(lines[1].startsWith("node .agent-hooks/cc-sdd-bootstrap/delegate.mjs "));
  assert.ok(lines[1].includes("--from claude"));
  assert.ok(lines[1].includes("--role debug"));
  assert.ok(lines[1].includes("--instructions"));
  assert.ok(lines[2].includes("終了コードが 0 以外"));
});

test("messageDeny は 3 つの役割それぞれのコマンドを示す", () => {
  for (const role of ["investigate", "review", "debug"]) {
    for (const kind of ["none", "succeeded"]) {
      const line2 = messageDeny(role, kind).split("\n")[1];
      assert.ok(line2.includes(`--role ${role}`), `${role}/${kind}`);
    }
  }
});

test("messageDeny は不正な役割・種類で TypeError を投げる", () => {
  assert.throws(() => messageDeny("implement", "none"), TypeError);
  assert.throws(() => messageDeny("review", "other"), TypeError);
});

test("recordPath は同じ入力で同じ道筋、根が違えば違う道筋を返す", () => {
  const tmp = "/tmp/some-dir";
  const a = recordPath(tmp, "/repo/a");
  assert.equal(a, recordPath(tmp, "/repo/a"));
  assert.notEqual(a, recordPath(tmp, "/repo/b"));
});

test("recordPath は tmpdir 配下の cc-sdd-bootstrap-delegate と 64 桁の 16 進名の .json を返す", () => {
  const tmp = "/tmp/some-dir";
  const file = recordPath(tmp, "/repo/a");
  assert.equal(path.dirname(file), path.join(tmp, "cc-sdd-bootstrap-delegate"));
  assert.match(path.basename(file), /^[0-9a-f]{64}\.json$/);
});

// ---- 担当の記録（再開の取り締まり。要件 8） ----

test("再開の文面は「再開」を使い、コマンドを 1 件示す", () => {
  const text = messageDeny("review", "none", "resume");
  assert.equal(text.split("\n").length, 3);
  assert.match(text, /再開/);
  assert.ok(!text.includes("起動できません"));
  assert.equal(messageDeny("review", "none"), messageDeny("review", "none", "launch"));
  assert.throws(() => messageDeny("review", "none", "x"), TypeError);
});

test("担当の記録（1 件）: 往復と検証（壊れた形・未知の役割・未来の時刻は ok:false）", () => {
  const now = 1_000_000;
  const parsed = parseAgent(serializeAgent("review", now), now);
  assert.deepEqual(parsed, { ok: true, role: "review", at: now });
  for (const bad of ["{", "[]", '{"version":2,"role":"review","at":1}', '{"version":1,"role":"implement","at":1}',
    `{"version":1,"role":"review","at":${now + 1}}`, '{"version":1,"role":"review","at":1.5}', '{"version":1,"at":1}']) {
    assert.equal(parseAgent(bad, now).ok, false, bad);
  }
  assert.throws(() => parseAgent("{}", "x"), TypeError);
  assert.throws(() => serializeAgent("implement", 1), TypeError);
  assert.throws(() => serializeAgent("review", 1.5), TypeError);
});

test("識別子はファイル名にしてよい形だけ（道筋の走査を防ぐ）", () => {
  for (const ok of ["af5a4e2c3bf368d86", "a", "A_b-9"]) assert.equal(isAgentId(ok), true, ok);
  for (const bad of ["", "../x", "a/b", "a.b", "a b", 5, null, undefined, "x".repeat(101)]) assert.equal(isAgentId(bad), false, String(bad));
  assert.equal(agentFile("/d", "../x"), null);
  assert.equal(agentFile("/d", "ag1"), "/d/ag1.json");
});

test("取り除く記録: 24 時間を超えたものだけ。新しい・未来・同時刻の記録や、件数が多くても消えない", () => {
  const now = 10 * AGENT_TTL_MS;
  assert.deepEqual(planPrune([
    { name: "old.json", at: now - AGENT_TTL_MS - 1 },
    { name: "edge.json", at: now - AGENT_TTL_MS },
    { name: "broken.json", at: null },
    { name: "new.json", at: now },
    { name: "future.json", at: now + 5000 },
    { name: "x.1.tmp", at: now - 10 },
  ], now).sort(), ["broken.json", "old.json"]);
  const many = Array.from({ length: 500 }, (_, i) => ({ name: `id${i}.json`, at: now - 1000 + i }));
  assert.deepEqual(planPrune(many, now), []);
});

test("担当の記録の置き場は委任の記録と同じ階層", () => {
  assert.match(agentsDir("/t", "/r"), /cc-sdd-bootstrap-delegate\/[0-9a-f]{64}\.agents$/);
});

test("agentTime: 形が記録なら（未来でも）時刻を返し、そうでなければ null", () => {
  assert.equal(agentTime('{"version":1,"role":"review","at":123}'), 123);
  assert.equal(agentTime(serializeAgent("debug", 9_999_999_999_999)), 9_999_999_999_999);
  for (const bad of ["{", "[]", "null", '{"at":1.5}', '{"at":-1}', '{"at":"1"}']) assert.equal(agentTime(bad), null, bad);
});
