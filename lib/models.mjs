// Codex のモデル名が実在するかの確認。`codex debug models` の一覧（visibility が list のもの）と照らす。
import { execFile } from 'node:child_process';

export class ModelError extends Error {}

// 実行できる Codex の一覧を返す。codex が無い・一覧が読めないときは null（確認できない）。
export function listCodexModels() {
  return new Promise((resolve) => {
    execFile('codex', ['debug', 'models'], { maxBuffer: 16 * 1024 * 1024, timeout: 30_000 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const json = JSON.parse(stdout);
        const models = Array.isArray(json) ? json : json.models;
        resolve(models.filter((m) => m.visibility === 'list').map((m) => m.slug));
      } catch {
        resolve(null);
      }
    });
  });
}

// 版の数字（gpt-6.2-sol の 6.2）を比べられる配列にする。読めなければ null。
function versionOf(slug) {
  const m = /^[A-Za-z]+-(\d+(?:\.\d+)*)-/.exec(slug);
  return m ? m[1].split('.').map(Number) : null;
}
function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// 短い名前（例: sol）を、一覧の正式名（gpt-6.2-sol）へ解決する。
// 名前を "-" で区切った部品のどれかと一致するものを探し、複数あれば版の最も新しいものを採る（同じ版が並ぶ・版が読めないときは null）。
function resolveName(name, available) {
  if (available.includes(name)) return { slug: name };
  const hits = available.filter((slug) => slug.split('-').includes(name));
  if (hits.length <= 1) return { slug: hits[0] ?? null, hits };
  const ranked = hits.map((slug) => ({ slug, v: versionOf(slug) }));
  if (ranked.some((r) => r.v === null)) return { slug: null, hits };
  ranked.sort((x, y) => compareVersions(y.v, x.v));
  return compareVersions(ranked[0].v, ranked[1].v) === 0 ? { slug: null, hits } : { slug: ranked[0].slug, hits };
}

// 使うモデルを一覧と照らす。短い名前は正式名へ解決して返す（models）。
// 解決できない（無い・複数に当たる）名前があれば ModelError。一覧が得られないときは、そのまま返して警告のみ。
export function checkCodexModels(codexModels, available) {
  if (available === null) {
    return { warning: 'codex コマンドからモデル一覧を取得できないため、Codex のモデル名の実在確認を省略しました。', models: codexModels };
  }
  const models = {};
  const problems = [];
  for (const [role, m] of Object.entries(codexModels)) {
    const r = resolveName(m.model, available);
    if (r.slug) models[role] = { ...m, model: r.slug };
    else problems.push(r.hits.length === 0 ? `${m.model}（該当なし）` : `${m.model}（版が決まりません: ${r.hits.join(', ')}）`);
  }
  if (problems.length > 0) {
    throw new ModelError(
      `Codex のモデル名を決められません: ${[...new Set(problems)].join(' / ')}\n` +
        `使えるモデル: ${available.join(', ')}\n` +
        '.cc-sdd-bootstrap.json の models.codex.<役割>.model で、正式名か、短い名前（例: sol。複数あれば最新の版）を指定してください。',
    );
  }
  return { warning: null, models };
}
