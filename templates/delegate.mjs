// 別の提供元の CLI にレビューを任せる入口（導入先の .cc-sdd-bootstrap/delegate.mjs に置かれる）。
// 使い方: node .cc-sdd-bootstrap/delegate.mjs --to claude|codex --model <名前> --effort <値> --instructions <指示のファイル>
// 終了コード: 0 = 成功（結果は標準出力）／ 3 = 使えない・失敗（呼び出し側は自分でレビューする）
import { spawnSync } from 'node:child_process';
import { closeSync, fstatSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const UNAVAILABLE = 3;
const TIMEOUT_MS = 20 * 60 * 1000;
// 委任された子が、さらに委任することを防ぐ目印
const GUARD_ENV = 'CC_SDD_BOOTSTRAP_DELEGATED';
// Claude の子に渡さない環境変数（親のセッションの設定が子に混ざらないように）
const CLAUDE_ENV_TO_DROP = ['CLAUDE_CODE_EFFORT_LEVEL', 'CLAUDE_EFFORT', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT'];
const READ_ONLY_GIT = ['git diff', 'git log', 'git show', 'git status'].map((c) => `Bash(${c}:*)`);

function fail(message) {
  process.stderr.write(`delegate: ${message}\n`);
  process.exit(UNAVAILABLE);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if (!['--to', '--model', '--effort', '--instructions'].includes(name)) fail(`unknown argument: ${name}`);
    if (value === undefined || value.startsWith('--')) fail(`${name} needs a value`);
    out[name.slice(2)] = value;
  }
  for (const key of ['to', 'model', 'effort', 'instructions']) if (!out[key]) fail(`--${key} is required`);
  if (!['claude', 'codex'].includes(out.to)) fail('--to must be claude or codex');
  if (!/^[A-Za-z0-9][A-Za-z0-9._\-[\]]*$/.test(out.model)) fail(`invalid model name: ${out.model}`);
  if (!/^[a-z]+$/.test(out.effort)) fail(`invalid effort: ${out.effort}`);
  return out;
}

// 子の CLI の引数。どちらも読み取り専用で動かす。
// codex は経過の出力が非常に長い（数万トークン）ため、最後の返答だけをファイルに書かせて、それだけを返す。
function buildCommand({ to, model, effort }, lastMessageFile) {
  if (to === 'codex') {
    return ['codex', ['-a', 'never', 'exec', '--sandbox', 'read-only', '--model', model, '--config', `model_reasoning_effort="${effort}"`, '--cd', process.cwd(), '--output-last-message', lastMessageFile, '-']];
  }
  return ['claude', ['-p', '--model', model, '--effort', effort, '--tools', 'Read,Grep,Glob,Bash', '--allowedTools', ['Read', 'Grep', 'Glob', ...READ_ONLY_GIT].join(','), '--permission-mode', 'dontAsk']];
}

function main() {
  if (process.env[GUARD_ENV]) fail('a delegated child must not delegate again');
  const args = parseArgs(process.argv.slice(2));
  const workDir = mkdtempSync(path.join(tmpdir(), 'cc-sdd-delegate-'));
  const lastMessageFile = path.join(workDir, 'last-message.txt');
  const [command, commandArgs] = buildCommand(args, lastMessageFile);

  const probe = spawnSync(command, ['--version'], { stdio: 'ignore', timeout: 30_000 });
  if (probe.error || probe.status !== 0) fail(`cannot run ${command} (not installed, or failed to start)`);

  let fd;
  try {
    fd = openSync(args.instructions, 'r');
    if (!fstatSync(fd).isFile()) fail(`the instructions path is not a regular file: ${args.instructions}`);
  } catch (e) {
    fail(`cannot read the instructions file: ${args.instructions} (${e.code ?? e.message})`);
  }

  const env = { ...process.env, [GUARD_ENV]: '1' };
  if (command === 'claude') for (const key of CLAUDE_ENV_TO_DROP) delete env[key];
  process.stderr.write(`delegate: to ${args.to} / model ${args.model} / effort ${args.effort} / read-only\n`);
  // 指示のファイルを、開いた記述子のまま標準入力にする
  const viaFile = command === 'codex';
  const r = spawnSync(command, commandArgs, { env, stdio: [fd, viaFile ? 'ignore' : 'inherit', viaFile ? 'pipe' : 'inherit'], timeout: TIMEOUT_MS, encoding: 'utf8' });
  closeSync(fd);
  let lastMessage = '';
  if (viaFile) {
    try { lastMessage = readFileSync(lastMessageFile, 'utf8'); } catch { /* 書かれなかった */ }
  }
  rmSync(workDir, { recursive: true, force: true });
  if (r.error) fail(`${command} failed to run (${r.error.code ?? r.error.message})`);
  if (r.status !== 0) fail(`${command} failed (exit code ${r.status})${viaFile && r.stderr ? `\n${r.stderr.slice(-800)}` : ''}`);
  if (viaFile) {
    if (!lastMessage.trim()) fail(`${command} returned an empty reply`);
    process.stdout.write(lastMessage.endsWith('\n') ? lastMessage : `${lastMessage}\n`);
  }
  process.exitCode = 0;
}

main();
