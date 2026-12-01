// 入口 delegate.mjs の固定の対応表・引数・起動の引数列・モデル名の選択・失敗時の案内を確かめる。
// 子の CLI（codex・claude）は PATH に置いた偽のスクリプトで代用し、受け取った引数・標準入力・環境変数を記録する。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
// 記録の道筋と読み取りの検証は、判定の部品をそのまま使って確かめる（書き手と読み手の食い違いを防ぐため）
import { parseRecords, recordPath } from "../.agent-hooks/cc-sdd-bootstrap/delegate-gate-rules.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hooksSrc = path.join(repo, ".agent-hooks/cc-sdd-bootstrap");

const levels = (...efforts) => efforts.map((effort) => ({ effort, description: effort }));
const FIVE = ["low", "medium", "high", "xhigh", "max"];
// 偽の codex debug models の既定の出力（優先度の小さいものが最新。hide は対象外）
const MODELS = { models: [
  { slug: "gpt-6.3-sol", visibility: "hide", priority: 0, supported_reasoning_levels: levels(...FIVE) },
  { slug: "gpt-6.2-sol", visibility: "list", priority: 1, supported_reasoning_levels: levels(...FIVE) },
  { slug: "gpt-6.2-astra", visibility: "list", priority: 2, supported_reasoning_levels: levels(...FIVE) },
  { slug: "gpt-6.1-terra", visibility: "list", priority: 3, supported_reasoning_levels: levels("low", "medium", "high", "xhigh") },
  { slug: "gpt-6-luna", visibility: "list", priority: 4, supported_reasoning_levels: levels("low", "medium", "high") },
] };
const CATALOG_OK = { out: JSON.stringify(MODELS), code: 0 };
// 偽の codex exec --help の振る舞い（ok: 承認を省く指定を出す新しい Codex・old: 出さない古い Codex・fail: 終了コード 1）
const HELP = {
  ok: { out: "  --dangerously-bypass-hook-trust  フックの承認の確認を省きます\n", code: 0 },
  old: { out: "  --sandbox <MODE>\n", code: 0 },
  fail: { out: "", code: 1 },
};
const CLAUDE_ENV = ["CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_EFFORT", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "KEEP_ME"];
// 停止時の共通の案内の行。標準エラーに出る回数を数える（「静的な定義」の語の出現数）
const hintCount = (stderr) => stderr.split("静的な定義").length - 1;
// 停止時の共通の案内の行（入口が標準エラーに出す形）
const HINT_LINE = "delegate: 同じ提供元の静的な定義で行うこともできます（Claude Code なら cc-sdd-investigate-haiku・cc-sdd-review-sonnet・cc-sdd-debug-sonnet、Codex は指揮役自身）。\n";

// 一時の根に入口と承認の規則だけを写し、偽の codex・claude を PATH の先頭に置く。
// 偽の CLI は診断の呼び出し（debug models・exec --help）を diag に、子の起動を launch に記録する。
// 記録の置き場（TMPDIR）は試験ごとの一時ディレクトリにし、利用者の記録を汚さない。
// rules: true は判定の部品を写す・false は写さない・"broken" は壊れた内容を写す
function fixture(t, { config, catalog = CATALOG_OK, help = "ok", exits = {}, rules = true } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "delegate-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tmp = mkdtempSync(path.join(os.tmpdir(), "delegate-tmp-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const hooks = path.join(root, ".agent-hooks/cc-sdd-bootstrap");
  mkdirSync(hooks, { recursive: true });
  const files = ["delegate.mjs", "codex-trust.mjs", "codex-trust-rules.mjs"];
  if (rules !== false) files.push("delegate-gate-rules.mjs");
  for (const f of files) copyFileSync(path.join(hooksSrc, f), path.join(hooks, f));
  if (rules === "broken") writeFileSync(path.join(hooks, "delegate-gate-rules.mjs"), "export const = ;\n");
  if (config !== undefined) writeFileSync(path.join(root, ".cc-sdd-bootstrap.json"), JSON.stringify(config));
  const bin = path.join(root, "bin");
  mkdirSync(bin);
  const launch = path.join(root, "launch.jsonl");
  const diag = path.join(root, "diag.log");
  const h = HELP[help];
  for (const name of ["codex", "claude"]) {
    const file = path.join(bin, name);
    writeFileSync(file, `#!${process.execPath}
const fs = require("fs");
const a = process.argv.slice(2);
const name = ${JSON.stringify(name)};
if (name === "codex" && a[0] === "debug" && a[1] === "models") {
  fs.appendFileSync(${JSON.stringify(diag)}, "debug models\\n");
  process.stdout.write(${JSON.stringify(catalog.out)}); process.exit(${catalog.code});
}
if (name === "codex" && a[0] === "exec" && a[1] === "--help") {
  fs.appendFileSync(${JSON.stringify(diag)}, "exec --help\\n");
  process.stdout.write(${JSON.stringify(h.out)}); process.exit(${h.code});
}
let stdin = "";
try { stdin = fs.readFileSync(0, "utf8"); } catch {}
const env = {};
for (const k of ${JSON.stringify(CLAUDE_ENV)}) if (k in process.env) env[k] = process.env[k];
fs.appendFileSync(${JSON.stringify(launch)}, JSON.stringify({ name, args: a, stdin, cwd: process.cwd(), env }) + "\\n");
process.stdout.write("子の出力 " + name + "\\n");
process.stderr.write("子の標準エラー " + name + "\\n");
// 終了コードは、呼び出しの環境変数 FAKE_EXIT_<名前> があればそれを優先する（同じ根で終了コードを変えて試すため）
const fakeExit = process.env["FAKE_EXIT_" + name];
process.exit(fakeExit !== undefined ? Number(fakeExit) : ${exits[name] ?? 0});
`);
    chmodSync(file, 0o755);
  }
  const instr = path.join(root, "instr.md");
  writeFileSync(instr, "指示\n");
  const records = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
  return {
    root,
    tmp,
    instr,
    bin,
    // 入口を呼ぶ。options.env は TMPDIR・PATH を含めて上書きできる
    run(args, { env = {}, cwd = root } = {}) {
      return spawnSync(process.execPath, [path.join(hooks, "delegate.mjs"), ...args], {
        cwd, encoding: "utf8", env: { ...process.env, TMPDIR: tmp, PATH: `${bin}:${process.env.PATH}`, ...env },
      });
    },
    // 子の起動の記録（診断の呼び出しは含まない）
    launches: () => records(launch).map((l) => JSON.parse(l)),
    // 診断の呼び出し（debug models・exec --help）の記録
    diags: () => records(diag),
    hooks,
  };
}

// 期待する起動の引数列（Codex の子）
const codexArgs = (model, effort, root, { bypass = true } = {}) => [
  "-a", "never", "exec", ...(bypass ? ["--dangerously-bypass-hook-trust"] : []), "--sandbox", "read-only",
  "--model", model, "--config", `model_reasoning_effort="${effort}"`, "--cd", root, "-",
];
// 期待する起動の引数列（Claude Code の子）
const claudeArgs = (model, effort) => ["-p", "--model", model, "--effort", effort, "--tools", "Read,Grep,Glob"];

// 固定の対応表: [from, 役割, 委任先, モデル, 推論量]
const CASES = [
  ["claude", "investigate", "codex", "gpt-6-luna", "high"],
  ["claude", "review", "codex", "gpt-6.1-terra", "medium"],
  ["claude", "debug", "codex", "gpt-6.1-terra", "medium"],
  ["codex", "investigate", "claude", "haiku", "high"],
  ["codex", "review", "claude", "sonnet", "medium"],
  ["codex", "debug", "claude", "sonnet", "medium"],
];

test("引数: 旧い引数（--orchestrator-model・--resolve-model・--to・--effort・--model）と不明な引数は終了 2", (t) => {
  const f = fixture(t);
  for (const extra of [["--orchestrator-model", "claude-opus-5"], ["--resolve-model"], ["--to", "same"], ["--effort", "high"], ["--model", "terra"], ["--foo"]]) {
    const r = f.run(["--from", "claude", "--role", "review", "--instructions", f.instr, ...extra]);
    assert.equal(r.status, 2, extra.join(" "));
    assert.equal(r.stderr, `delegate: 不明な引数です: ${extra[0]}\n${HINT_LINE}`);
  }
  assert.deepEqual(f.launches(), []);
  assert.deepEqual(f.diags(), []);
});

test("引数: --role implement は子を起動せず、同じ提供元の静的な定義を案内する", (t) => {
  const f = fixture(t);
  for (const from of ["claude", "codex"]) {
    const r = f.run(["--from", from, "--role", "implement", "--instructions", f.instr]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^delegate: --role implement は別の提供元へ委任しません。子は起動しません\n/);
    assert.equal(hintCount(r.stderr), 1, r.stderr);
  }
  assert.deepEqual(f.launches(), []);
  assert.deepEqual(f.diags(), []);
});

test("引数: --from・--role・--instructions の欠落、値の無い指定、不正な値は理由を出して終了 2", (t) => {
  const f = fixture(t);
  const cases = [
    [["--role", "review", "--instructions", f.instr], /--from は claude か codex/],
    [["--from", "claude", "--instructions", f.instr], /--role は investigate・review・debug/],
    [["--from", "claude", "--role", "review"], /--instructions（指示のファイル）が必要です/],
    [["--role", "review", "--instructions", f.instr, "--from"], /--from の値がありません/],
    [["--from", "other", "--role", "review", "--instructions", f.instr], /--from は claude か codex/],
    [["--from", "claude", "--role", "foo", "--instructions", f.instr], /--role は investigate・review・debug/],
  ];
  for (const [args, message] of cases) {
    const r = f.run(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^delegate: /);
    assert.match(r.stderr, message);
  }
  assert.deepEqual(f.launches(), []);
});

test("固定の対応: Claude Code から Codex へは調査 luna・高、レビューとデバッグ terra・中。読み取り専用", (t) => {
  const f = fixture(t);
  for (const [from, role, provider, model, effort] of CASES.filter((c) => c[0] === "claude")) {
    const r = f.run(["--from", from, "--role", role, "--instructions", f.instr]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stderr.includes(`委任先: ${provider} モデル: ${model} 推論量: ${effort} 権限: read-only\n`), r.stderr);
  }
  const launches = f.launches();
  assert.deepEqual(launches.map((c) => c.args), [
    codexArgs("gpt-6-luna", "high", f.root),
    codexArgs("gpt-6.1-terra", "medium", f.root),
    codexArgs("gpt-6.1-terra", "medium", f.root),
  ]);
  for (const c of launches) assert.equal(c.name, "codex");
});

test("固定の対応: Codex から Claude Code へは調査 haiku・高、レビューとデバッグ sonnet・中。読み取り専用", (t) => {
  const f = fixture(t);
  for (const [from, role, provider, model, effort] of CASES.filter((c) => c[0] === "codex")) {
    const r = f.run(["--from", from, "--role", role, "--instructions", f.instr]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stderr.includes(`委任先: ${provider} モデル: ${model} 推論量: ${effort} 権限: read-only\n`), r.stderr);
  }
  const launches = f.launches();
  assert.deepEqual(launches.map((c) => c.args), [
    claudeArgs("haiku", "high"),
    claudeArgs("sonnet", "medium"),
    claudeArgs("sonnet", "medium"),
  ]);
  for (const c of launches) assert.equal(c.name, "claude");
  // Claude の子はモデル名の一覧を使わない
  assert.deepEqual(f.diags().filter((d) => d === "debug models"), []);
});

test("起動: 指示のファイルを子の標準入力に渡し、作業場所は根、子の出力と終了の 1 行を出す", (t) => {
  const f = fixture(t);
  writeFileSync(f.instr, "実装の指示\n本文\n");
  const r = f.run(["--from", "claude", "--role", "review", "--instructions", f.instr]);
  assert.equal(r.status, 0, r.stderr);
  const [c] = f.launches();
  assert.equal(c.stdin, "実装の指示\n本文\n");
  assert.equal(realpathSync(c.cwd), realpathSync(f.root));
  assert.match(r.stderr, /子の標準エラー codex/);
  assert.match(r.stderr, /委任先の終了: 成功（終了コード 0）\n$/);
});

test("起動: 呼び出し元の場所に依らず、子の作業場所は根になる", (t) => {
  const f = fixture(t);
  const r = f.run(["--from", "codex", "--role", "review", "--instructions", f.instr], { cwd: os.tmpdir() });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(realpathSync(f.launches()[0].cwd), realpathSync(f.root));
});

test("起動: 呼び出し元の推論量の環境変数と Claude Code のセッションの環境変数は偽の claude に渡らない", (t) => {
  const f = fixture(t);
  const r = f.run(["--from", "codex", "--role", "review", "--instructions", f.instr], {
    env: { CLAUDE_CODE_EFFORT_LEVEL: "max", CLAUDE_EFFORT: "max", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli", KEEP_ME: "残す" },
  });
  assert.equal(r.status, 0, r.stderr);
  const launches = f.launches();
  assert.equal(launches.length, 1);
  assert.deepEqual(launches[0].env, { KEEP_ME: "残す" });
});

test("承認を省く指定: 既定の Codex の子に付き、起動の直前に標準エラーへ 1 行出す", (t) => {
  const f = fixture(t);
  const r = f.run(["--from", "claude", "--role", "review", "--instructions", f.instr]);
  assert.equal(r.status, 0, r.stderr);
  const notice = "delegate: 承認の確認を省く指定（--dangerously-bypass-hook-trust）を付けて委任先を起動します\n";
  assert.ok(r.stderr.includes(notice), r.stderr);
  assert.ok(r.stderr.indexOf(notice) < r.stderr.indexOf("子の標準エラー codex"));
  assert.equal(f.launches()[0].args[3], "--dangerously-bypass-hook-trust");
});

test("承認を省く指定: codex.trustHooks が true なら付く。false なら付けず、exec --help も呼ばない", (t) => {
  const on = fixture(t, { config: { codex: { trustHooks: true } } });
  assert.equal(on.run(["--from", "claude", "--role", "review", "--instructions", on.instr]).status, 0);
  assert.equal(on.launches()[0].args[3], "--dangerously-bypass-hook-trust");

  const off = fixture(t, { config: { codex: { trustHooks: false } } });
  const r = off.run(["--from", "claude", "--role", "review", "--instructions", off.instr]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(off.launches()[0].args, codexArgs("gpt-6.1-terra", "medium", off.root, { bypass: false }));
  assert.ok(!off.diags().includes("exec --help"));
  assert.doesNotMatch(r.stderr, /承認の確認を省く指定/);
});

test("承認を省く指定: 古い Codex（指定が exec --help に出ない）や exec --help が失敗する Codex では子を起動せず終了 2", (t) => {
  for (const help of ["old", "fail"]) {
    const f = fixture(t, { help });
    const r = f.run(["--from", "claude", "--role", "review", "--instructions", f.instr]);
    assert.equal(r.status, 2, help);
    assert.match(r.stderr, /受け付けません/);
    assert.match(r.stderr, /--dangerously-bypass-hook-trust/);
    assert.deepEqual(f.launches(), []);
  }
});

test("承認を省く指定: 指定を付けた子が終了コード 2 で終わると拒否の可能性を案内し、終了コード 1 では案内しない", (t) => {
  const two = fixture(t, { exits: { codex: 2 } });
  const r2 = two.run(["--from", "claude", "--role", "review", "--instructions", two.instr]);
  assert.equal(r2.status, 2);
  assert.match(r2.stderr, /引数の拒否の可能性/);

  const one = fixture(t, { exits: { codex: 1 } });
  const r1 = one.run(["--from", "claude", "--role", "review", "--instructions", one.instr]);
  assert.equal(r1.status, 1);
  assert.doesNotMatch(r1.stderr, /引数の拒否の可能性/);
});

test("起動: 子の終了コードをそのまま返し、失敗の 1 行を出す", (t) => {
  const f = fixture(t, { exits: { codex: 7 } });
  const r = f.run(["--from", "claude", "--role", "review", "--instructions", f.instr]);
  assert.equal(r.status, 7);
  assert.match(r.stderr, /委任先の終了: 失敗（終了コード 7）\n$/);
});

test("起動: 指示のファイルが読めない・通常のファイルでないときは終了 2 で、子を起動しない", (t) => {
  const f = fixture(t);
  const missing = f.run(["--from", "claude", "--role", "review", "--instructions", `${f.root}/no-such.md`]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /指示のファイルを読み取れません/);
  const dir = f.run(["--from", "claude", "--role", "review", "--instructions", f.root]);
  assert.equal(dir.status, 2);
  assert.match(dir.stderr, /通常のファイル/);
  assert.deepEqual(f.launches(), []);
});

test("起動: CLI が起動できない（PATH に無い）ときは理由と同じ提供元の定義の案内を出して終了 2", (t) => {
  const f = fixture(t);
  rmSync(path.join(f.bin, "claude"));
  // 偽の置き場だけを PATH にし、本物の claude を見つけないようにする
  const r = f.run(["--from", "codex", "--role", "review", "--instructions", f.instr], { env: { PATH: f.bin } });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /委任先の CLI（claude）を起動できません/);
  assert.equal(hintCount(r.stderr), 1, r.stderr);
  assert.deepEqual(f.launches(), []);
});

test("モデル名の選択: Codex の一覧から -<系統> で終わる表示対象のうち、優先度が最小のものを使う", (t) => {
  const models = { models: [
    { slug: "gpt-7-terra", visibility: "list", priority: 5 },
    { slug: "gpt-6.0-terra", visibility: "list", priority: 1 },
    { slug: "gpt-0-terra", visibility: "hide", priority: 0 },
  ] };
  const f = fixture(t, { catalog: { out: JSON.stringify(models), code: 0 } });
  const r = f.run(["--from", "claude", "--role", "review", "--instructions", f.instr]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.launches()[0].args[f.launches()[0].args.indexOf("--model") + 1], "gpt-6.0-terra");
  assert.ok(f.diags().includes("debug models"));
});

test("モデル名の選択: 優先度が無いモデルは最大値扱いで、優先度のあるモデルより後になる", (t) => {
  const models = { models: [
    { slug: "gpt-6-terra", visibility: "list" },
    { slug: "gpt-5-terra", visibility: "list", priority: 9 },
  ] };
  const f = fixture(t, { catalog: { out: JSON.stringify(models), code: 0 } });
  const r = f.run(["--from", "claude", "--role", "debug", "--instructions", f.instr]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.launches()[0].args[f.launches()[0].args.indexOf("--model") + 1], "gpt-5-terra");
});

test("モデル名の選択: 末尾が -<系統> でない候補は、途中に系統の語があり優先度が最小でも選ばない（luna・terra）", (t) => {
  // 途中に系統の語を含むが末尾が -<系統> でない候補を、優先度 0（最小）で先頭に置く。部分一致で選ぶ実装なら、これが選ばれて失敗する
  const decoys = [
    { slug: "gpt-luna-extra", visibility: "list", priority: 0 },
    { slug: "gpt-terra-extra", visibility: "list", priority: 0 },
    { slug: "gpt-6.1-terra-mini", visibility: "list", priority: 0 },
    { slug: "gpt-6-luna-mini", visibility: "list", priority: 0 },
  ];
  for (const [role, expected] of [["investigate", "gpt-6-luna"], ["review", "gpt-6.1-terra"]]) {
    const f = fixture(t, { catalog: { out: JSON.stringify({ models: [...decoys, ...MODELS.models] }), code: 0 } });
    const r = f.run(["--from", "claude", "--role", role, "--instructions", f.instr]);
    assert.equal(r.status, 0, r.stderr);
    const args = f.launches()[0].args;
    assert.equal(args[args.indexOf("--model") + 1], expected, role);
  }
});

test("モデル名の選択: 一覧が取れない・壊れている・該当が無いときは理由と案内を出して終了 2（子を起動しない）", (t) => {
  const cases = [
    [{ out: "", code: 1 }, "investigate", "一覧"],
    [{ out: "not json", code: 0 }, "investigate", "一覧"],
    [{ out: JSON.stringify({ models: [{ slug: "gpt-6.1-terra", visibility: "list", priority: 3 }] }), code: 0 }, "investigate", "一覧"],
  ];
  for (const [catalog, role] of cases) {
    const f = fixture(t, { catalog });
    const r = f.run(["--from", "claude", "--role", role, "--instructions", f.instr]);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /Codex のモデルの一覧から luna のモデル名を求められません/);
    assert.equal(hintCount(r.stderr), 1, r.stderr);
    assert.match(r.stderr, /同じ提供元の静的な定義で行うこともできます（Claude Code なら cc-sdd-investigate-haiku・cc-sdd-review-sonnet・cc-sdd-debug-sonnet、Codex は指揮役自身）。/);
    assert.deepEqual(f.launches(), []);
  }
});

test("モデル名の選択: 一覧が取れなくても Codex から Claude Code への委任は一覧を使わず起動する", (t) => {
  const f = fixture(t, { catalog: { out: "", code: 1 } });
  const r = f.run(["--from", "codex", "--role", "investigate", "--instructions", f.instr]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(f.launches()[0].args, claudeArgs("haiku", "high"));
});

test("停止: 不明な引数・必須の欠落・指示のファイル不良・--role implement・一覧の失敗・CLI の起動失敗は、案内をちょうど 1 回出して終了 2", (t) => {
  const f = fixture(t);
  const noMod = fixture(t, { catalog: { out: "", code: 1 } });
  const noCli = fixture(t);
  rmSync(path.join(noCli.bin, "claude"));
  const cases = [
    ["不明な引数", f, ["--from", "claude", "--role", "review", "--instructions", f.instr, "--foo"], {}],
    ["必須の欠落", f, ["--role", "review", "--instructions", f.instr], {}],
    ["指示のファイル不良", f, ["--from", "claude", "--role", "review", "--instructions", path.join(f.root, "no-such.md")], {}],
    ["--role implement", f, ["--from", "claude", "--role", "implement", "--instructions", f.instr], {}],
    ["一覧の失敗", noMod, ["--from", "claude", "--role", "review", "--instructions", noMod.instr], {}],
    ["CLI の起動失敗", noCli, ["--from", "codex", "--role", "review", "--instructions", noCli.instr], { PATH: noCli.bin }],
  ];
  for (const [label, fx, args, env] of cases) {
    const r = fx.run(args, { env });
    assert.equal(r.status, 2, label);
    assert.equal(hintCount(r.stderr), 1, `${label}: ${r.stderr}`);
    // 通常の要約行（委任先: …）が先に出ることがあるため、停止の理由と案内の行は末尾で確かめる
    assert.match(r.stderr, /delegate: [^\n]+\n/, label);
    assert.ok(r.stderr.endsWith(HINT_LINE), `${label}: ${r.stderr}`);
    assert.deepEqual(fx.launches(), [], label);
  }
});

test("入口は子を起動するとき subagent-roles.mjs を読み込まない", () => {
  const source = readFileSync(path.join(hooksSrc, "delegate.mjs"), "utf8");
  assert.doesNotMatch(source, /subagent-roles/);
});

// 記録ファイルの道筋（書き手の根は実体のパス）と、記録の読み取り（判定の部品の検証）
const recordFile = (f) => recordPath(f.tmp, realpathSync(f.root));
const readRecords = (f) => {
  const file = recordFile(f);
  assert.ok(existsSync(file), `記録ファイルがありません: ${file}`);
  const parsed = parseRecords(readFileSync(file, "utf8"), Date.now());
  assert.equal(parsed.ok, true, "記録ファイルの形が想定と違います");
  return parsed.records;
};
const REVIEW_ARGS = (f) => ["--from", "claude", "--role", "review", "--instructions", f.instr];

test("記録: 子の成功（終了コード 0）を、指揮役・役割・時刻・終了コードつきで記録する", (t) => {
  const f = fixture(t);
  const before = Date.now();
  const r = f.run(REVIEW_ARGS(f));
  const after = Date.now();
  assert.equal(r.status, 0, r.stderr);
  const entry = readRecords(f).claude.review;
  assert.equal(entry.code, 0);
  assert.ok(entry.at >= before && entry.at <= after, `時刻が実行時刻の近くにありません: ${entry.at}`);
});

test("記録: 子の失敗は、その終了コード（7）で記録する", (t) => {
  const f = fixture(t, { exits: { codex: 7 } });
  const r = f.run(REVIEW_ARGS(f));
  assert.equal(r.status, 7, r.stderr);
  assert.equal(readRecords(f).claude.review.code, 7);
});

test("記録: Codex のモデルの一覧が取れないときは終了コード 2 で記録する", (t) => {
  const f = fixture(t, { catalog: { out: "", code: 1 } });
  const r = f.run(REVIEW_ARGS(f));
  assert.equal(r.status, 2, r.stderr);
  assert.equal(readRecords(f).claude.review.code, 2);
});

test("記録: 承認を省く指定が使えない古い Codex では終了コード 2 で記録する", (t) => {
  const f = fixture(t, { help: "old" });
  const r = f.run(REVIEW_ARGS(f));
  assert.equal(r.status, 2, r.stderr);
  assert.equal(readRecords(f).claude.review.code, 2);
});

test("記録: CLI が起動できない（PATH に無い）ときは終了コード 2 で、指揮役 codex の記録になる", (t) => {
  const f = fixture(t);
  rmSync(path.join(f.bin, "claude"));
  const r = f.run(["--from", "codex", "--role", "investigate", "--instructions", f.instr], { env: { PATH: f.bin } });
  assert.equal(r.status, 2, r.stderr);
  assert.equal(readRecords(f).codex.investigate.code, 2);
  assert.equal(readRecords(f).claude, undefined);
});

test("記録しない: 引数の誤り・--role implement・指示のファイルが読めないときは、記録ファイルを作らない", (t) => {
  const f = fixture(t);
  const cases = [
    ["--from", "claude", "--role", "review", "--instructions", f.instr, "--foo"],
    ["--from", "claude", "--role", "implement", "--instructions", f.instr],
    ["--from", "claude", "--role", "review", "--instructions", path.join(f.root, "no-such.md")],
  ];
  for (const args of cases) {
    const r = f.run(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.ok(!existsSync(recordFile(f)), `記録されてはいけない場合に記録されました: ${args.join(" ")}`);
  }
});

test("記録の書き込みが失敗しても、出力と終了コードは記録できる場合と同じ", (t) => {
  const good = fixture(t);
  const goodRun = good.run(REVIEW_ARGS(good));
  // 記録の置き場を、ディレクトリを作れないファイルにする（mkdir が失敗する）
  const blocked = fixture(t);
  const notDir = path.join(blocked.root, "not-a-dir");
  writeFileSync(notDir, "x\n");
  const badRun = blocked.run(REVIEW_ARGS(blocked), { env: { TMPDIR: notDir } });
  // 前提: 両方とも子まで起動して成功している（記録より前の別の理由で同じ失敗になっていない）
  assert.equal(goodRun.status, 0);
  assert.equal(good.launches().length, 1);
  assert.equal(blocked.launches().length, 1);
  assert.equal(badRun.status, goodRun.status);
  assert.equal(badRun.stderr, goodRun.stderr);
  assert.equal(badRun.stdout, goodRun.stdout);
  // 引数の中の根（--cd）は試験ごとに違うため、根の部分を同じ記号に置き換えて比べる
  const normalize = (fx) => JSON.stringify(fx.launches().map((c) => c.args)).split(fx.root).join("<ROOT>");
  assert.equal(normalize(blocked), normalize(good));
});

test("記録: 同じ役割の新しい記録が前の記録を置き換え、別の役割・別の指揮役の記録は保つ", (t) => {
  // 記録の鍵は根（リポジトリの頂点）なので、同じ根の 1 つの導入先で、子の終了コードだけを変えて試す
  const f = fixture(t);
  const runWith = (args, codexExit) => f.run(args, { env: { FAKE_EXIT_codex: String(codexExit) } });

  // 失敗（7）→ 成功（0）: 拒否の側へ切り替わる
  runWith(REVIEW_ARGS(f), 7);
  assert.equal(readRecords(f).claude.review.code, 7);
  runWith(REVIEW_ARGS(f), 0);
  assert.equal(readRecords(f).claude.review.code, 0);

  // 成功（0）→ 失敗（5）: 許可の側へ切り替わる
  runWith(REVIEW_ARGS(f), 5);
  assert.equal(readRecords(f).claude.review.code, 5);

  // 別の役割（調査）の記録は、レビューの記録を消さずに追加される
  runWith(["--from", "claude", "--role", "investigate", "--instructions", f.instr], 0);
  let records = readRecords(f);
  assert.equal(records.claude.review.code, 5);
  assert.equal(records.claude.investigate.code, 0);

  // 別の指揮役（codex）の記録も、claude の記録を消さない
  runWith(["--from", "codex", "--role", "review", "--instructions", f.instr], 0);
  records = readRecords(f);
  assert.equal(records.codex.review.code, 0);
  assert.equal(records.claude.review.code, 5);
  assert.equal(records.claude.investigate.code, 0);
});

test("部品を写さない導入先でも、委任は従来どおり動き、記録は作られない", (t) => {
  const f = fixture(t, { rules: false });
  const r = f.run(REVIEW_ARGS(f));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.launches().length, 1);
  assert.ok(!existsSync(recordFile(f)));
});

test("部品が壊れている導入先でも、委任は従来どおり動く（記録だけを諦める）", (t) => {
  const f = fixture(t, { rules: "broken" });
  const r = f.run(REVIEW_ARGS(f));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.launches().length, 1);
  assert.ok(!existsSync(recordFile(f)));
});
