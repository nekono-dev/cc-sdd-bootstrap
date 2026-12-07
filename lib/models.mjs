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

// 使うモデルが一覧に無ければ ModelError。一覧が得られないときは警告のみ返す。
export function checkCodexModels(codexModels, available) {
  if (available === null) {
    return { warning: 'codex コマンドからモデル一覧を取得できないため、Codex のモデル名の実在確認を省略しました。' };
  }
  const unknown = [...new Set(Object.values(codexModels).map((m) => m.model))].filter((m) => !available.includes(m));
  if (unknown.length > 0) {
    throw new ModelError(
      `Codex に存在しないモデル名があります: ${unknown.join(', ')}\n` +
        `使えるモデル: ${available.join(', ')}\n` +
        '.cc-sdd-bootstrap.json の models.codex.<役割>.model で指定し直してください。',
    );
  }
  return { warning: null };
}
