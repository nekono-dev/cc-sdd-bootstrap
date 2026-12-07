// 子のエージェントの役割と、役割ごとの既定のモデル・思考量。
// 役割は cc-sdd のスキルが子を起動する箇所に合わせた 5 つ。

export const ROLE_NAMES = ['implement', 'investigate', 'review', 'debug', 'author'];

// 役割ごとの説明・道具・指示文。tools が null のときは親と同じ道具をすべて使える。
export const ROLES = {
  implement: {
    description: 'cc-sdd の実装の役割。親から渡された 1 つのタスクの範囲だけを実装・検証する。',
    tools: null,
    instructions:
      'あなたは cc-sdd の実装役です。親から渡された 1 つのタスクの範囲だけを実装・検証し、範囲外には手を出さないこと。' +
      '結果は親が指定した形式（Status Report など）で簡潔に報告すること。',
  },
  investigate: {
    description: 'cc-sdd の調査の役割。読み取り専用で調べ、要点だけを返す。',
    tools: ['Read', 'Grep', 'Glob'],
    instructions:
      'あなたは cc-sdd の調査役です。ファイルを変更せず、依頼された範囲だけを調べること。' +
      '生の検索結果を貼らず、要点だけを簡潔に報告すること。',
  },
  review: {
    description: 'cc-sdd のレビュー・検証の役割。読み取り専用で、git diff やテスト実行は行ってよい。',
    // git diff やテストの実行に Bash が要る。読み取り専用は指示文で縛る。
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    instructions:
      'あなたは cc-sdd のレビュー役です。ファイルを変更しないこと。実際の差分（git diff）とテスト結果を根拠に、' +
      '親が指定した形式（Review Verdict など）で簡潔に判定を報告すること。',
  },
  debug: {
    description: 'cc-sdd の原因調査の役割。読み取り専用で根本原因を特定する。',
    tools: ['Read', 'Grep', 'Glob'],
    instructions:
      'あなたは cc-sdd の原因調査役です。ファイルを変更せず、根本原因を特定すること。' +
      '結果は親が指定した形式（Debug Report など）で簡潔に報告すること。',
  },
  author: {
    description: 'cc-sdd の仕様作成の役割。要件・設計・タスクの文書を作る。',
    tools: null,
    instructions:
      'あなたは cc-sdd の仕様作成役です。親から渡された機能の範囲だけで、要件・設計・タスクを作成すること。' +
      '他の機能の仕様には手を出さず、結果は簡潔に報告すること。',
  },
};

// 既定のモデル・思考量。設定ファイルの models で一部だけ上書きできる。
// Claude は別名（haiku / sonnet / opus）を使う。Codex のモデル名は `codex debug models` で実在を確認した値。
export const DEFAULT_MODELS = {
  claude: {
    implement: { model: 'haiku', effort: 'high' },
    investigate: { model: 'haiku', effort: 'high' },
    review: { model: 'sonnet', effort: 'medium' },
    debug: { model: 'sonnet', effort: 'medium' },
    author: { model: 'sonnet', effort: 'high' },
  },
  codex: {
    implement: { model: 'gpt-6-luna', effort: 'high' },
    investigate: { model: 'gpt-6-luna', effort: 'high' },
    review: { model: 'gpt-6.2-sol', effort: 'medium' },
    debug: { model: 'gpt-6.2-sol', effort: 'medium' },
    author: { model: 'gpt-6.2-sol', effort: 'high' },
  },
};

export const EFFORTS = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
};

// 子の定義名。Claude はハイフン、Codex は下線（Codex は name フィールドで識別する）。
export const agentName = (vendor, role) =>
  vendor === 'claude' ? `cc-sdd-${role}` : `cc_sdd_${role}`;
