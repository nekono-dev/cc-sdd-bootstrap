// 子のエージェントの役割と、役割ごとの既定のモデル・思考量。
// 役割は cc-sdd のスキルが子を起動する箇所に合わせた 5 つ。

export const ROLE_NAMES = ['implement', 'investigate', 'review', 'debug', 'author'];

// 役割ごとの説明・道具・指示文。tools が null のときは親と同じ道具をすべて使える。
export const ROLES = {
  implement: {
    description: 'cc-sdd implementer. Implements and verifies exactly one task handed over by the parent.',
    tools: null,
    instructions:
      'You are the cc-sdd implementer. Implement and verify only the single task handed over by the parent; do not touch anything outside its scope. ' +
      'Report concisely in the format the parent specifies (e.g. Status Report). ',
  },
  investigate: {
    description: 'cc-sdd investigator. Read-only research that returns only the key points.',
    tools: ['Read', 'Grep', 'Glob'],
    instructions:
      'You are the cc-sdd investigator. Do not modify files; investigate only the requested scope. ' +
      'Do not paste raw search results; report only the key points, concisely. ',
  },
  review: {
    description: 'cc-sdd reviewer and verifier. Read-only; running git diff and tests is allowed.',
    // git diff やテストの実行に Bash が要る。読み取り専用は指示文で縛る。
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    instructions:
      'You are the cc-sdd reviewer. Do not modify files. Base your judgment on the actual diff (git diff) and test results, ' +
      'and report concisely in the format the parent specifies (e.g. Review Verdict). ',
  },
  debug: {
    description: 'cc-sdd debugger. Read-only root-cause analysis.',
    tools: ['Read', 'Grep', 'Glob'],
    instructions:
      'You are the cc-sdd debugger. Do not modify files; identify the root cause. ' +
      'Report concisely in the format the parent specifies (e.g. Debug Report). ',
  },
  author: {
    description: 'cc-sdd spec author. Writes requirements, design and task documents.',
    tools: null,
    instructions:
      'You are the cc-sdd spec author. Write requirements, design and tasks only for the feature handed over by the parent. ' +
      'Do not touch the specs of other features; report concisely. ',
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
