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
    super('A read or a write of the database failed.', options)
  }
}

/** 書き込みが一意制約に当たった。その値はすでに存在する。 */
export class UniqueConstraintError extends Error {
  override readonly name = 'UniqueConstraintError'

  constructor(options: { readonly cause: unknown }) {
    super('A write hit a unique constraint.', options)
  }
}

/** 書き込みが外部キー制約に当たった。親の行がすでに無い。 */
export class ForeignKeyConstraintError extends Error {
  override readonly name = 'ForeignKeyConstraintError'

  constructor(options: { readonly cause: unknown }) {
    super('A write hit a foreign key constraint.', options)
  }
}

/** GitHub または Google が想定どおりに応答しなかった。 */
export class OauthProviderError extends Error {
  override readonly name = 'OauthProviderError'

  constructor(options: { readonly cause: unknown }) {
    super('The OAuth provider did not answer as expected.', options)
  }
}

/** Resend がメールを受け付けなかった。 */
export class MailError extends Error {
  override readonly name = 'MailError'

  constructor(options: { readonly cause: unknown }) {
    super('Resend did not take a mail.', options)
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
 * 間違ったコードが多すぎて、そのユーザーの 2 段階目をロックしている（429）。`retryAfter` は
 * 残りの秒数。
 */
export class TooManyRequestsError extends Error {
  override readonly name = 'TooManyRequestsError'
  readonly retryAfter: number

  constructor(options: { readonly retryAfter: number }) {
    super(`The second step is locked for ${options.retryAfter} seconds.`)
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
    super(`The token is ${options.reason}.`)
    this.reason = options.reason
  }
}
