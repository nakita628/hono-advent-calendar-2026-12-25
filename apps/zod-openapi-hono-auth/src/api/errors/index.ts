// API の失敗の一覧。どれも `Error` を継承しただけの class で、失敗した関数がこれを投げ、
// 呼び出し側が `error instanceof XxxError` で見分ける。
//
// `name` はあえてリテラル型にしている。TypeScript は class を形で比べるので、同じフィールドを
// 持つエラーの class が 2 つあると同じ型になってしまう。リテラルにしておくと、`instanceof` で
// 絞り込んだときに別の型として扱われる。

/** データベースの読み書きに失敗した。 */
export class DatabaseError extends Error {
  override readonly name = 'DatabaseError'

  constructor(options: { readonly cause: unknown }) {
    super('データベースの読み書きに失敗しました', options)
  }
}

/** 書き込みが一意制約に当たった。その値はすでに存在する。 */
export class UniqueConstraintError extends Error {
  override readonly name = 'UniqueConstraintError'

  constructor(options: { readonly cause: unknown }) {
    super('一意制約に当たりました', options)
  }
}

/** 書き込みが外部キー制約に当たった。親の行がすでに無い。 */
export class ForeignKeyConstraintError extends Error {
  override readonly name = 'ForeignKeyConstraintError'

  constructor(options: { readonly cause: unknown }) {
    super('外部キー制約に当たりました', options)
  }
}

/** GitHub または Google が想定どおりに応答しなかった。 */
export class OauthProviderError extends Error {
  override readonly name = 'OauthProviderError'

  constructor(options: { readonly cause: unknown }) {
    super('GitHub または Google が想定どおりに応答しませんでした', options)
  }
}

/** Resend がメールを受け付けなかった。 */
export class MailError extends Error {
  override readonly name = 'MailError'

  constructor(options: { readonly cause: unknown }) {
    super('Resend がメールを受け付けませんでした', options)
  }
}

/**
 * リクエストがいまの状態に合わない（409）。その値はすでに登録されている、または前の手順が
 * 済んでいない。`message` はクライアントに見せる。
 */
export class ConflictError extends Error {
  override readonly name = 'ConflictError'
}

/**
 * ログイン中のユーザーからのリクエストではない、または本人であることを示すもの（パスワード、
 * ログインの 2 段階目のコード、メールのリンクのトークン）が通らなかった（401）。
 * `message` はクライアントに見せる。
 */
export class UnauthorizedError extends Error {
  override readonly name = 'UnauthorizedError'
}

/**
 * ログインはしているが、その操作のためにさらに求めるコードが正しくない（403）。
 * `message` はクライアントに見せる。
 */
export class ForbiddenError extends Error {
  override readonly name = 'ForbiddenError'
}

/**
 * 試行が多すぎるので、しばらく受け付けない（429）。間違ったコードが続いて 2 段階目をロックして
 * いるか、同じアドレスへのログインの試行が 1 分間の回数を超えた。`retryAfter` は待つ秒数。
 */
export class TooManyRequestsError extends Error {
  override readonly name = 'TooManyRequestsError'
  readonly retryAfter: number

  constructor(options: { readonly retryAfter: number }) {
    super(`試行が多すぎます（あと ${options.retryAfter} 秒）`)
    this.retryAfter = options.retryAfter
  }
}

/**
 * トークンが検証を通らなかった。`reason` で、期限切れ（普通に起こる）と不正（署名・発行者・
 * audience・type の不一致、または失効したログイン）を見分ける。クライアントには見せない。
 * どちらも 401 になる。
 */
export class InvalidTokenError extends Error {
  override readonly name = 'InvalidTokenError'
  readonly reason: 'expired' | 'invalid'

  constructor(options: { readonly reason: 'expired' | 'invalid' }) {
    super(options.reason === 'expired' ? 'トークンの期限が切れています' : 'トークンが不正です')
    this.reason = options.reason
  }
}
