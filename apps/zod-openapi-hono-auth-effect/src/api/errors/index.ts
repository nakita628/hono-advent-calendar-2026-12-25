import { Schema } from 'effect'

// API の失敗の一覧。どれも `Schema.TaggedError` で、handler が見分けるための `_tag` を持つ
// （`Match.tag` … `Match.exhaustive`）。失敗させるときは `return yield* new XxxError(...)` と書く。

/** データベースの読み書きに失敗した。 */
export class DatabaseError extends Schema.TaggedError<DatabaseError>()('DatabaseError', {
  cause: Schema.Defect(),
}) {}

/** 書き込みが一意制約に当たった。その値はすでに存在する。 */
export class UniqueConstraintError extends Schema.TaggedError<UniqueConstraintError>()(
  'UniqueConstraintError',
  { cause: Schema.Defect() },
) {}

/** 書き込みが外部キー制約に当たった。親の行がすでに無い。 */
export class ForeignKeyConstraintError extends Schema.TaggedError<ForeignKeyConstraintError>()(
  'ForeignKeyConstraintError',
  { cause: Schema.Defect() },
) {}

/** GitHub または Google が想定どおりに応答しなかった。 */
export class OauthProviderError extends Schema.TaggedError<OauthProviderError>()(
  'OauthProviderError',
  { cause: Schema.Defect() },
) {}

/** Resend がメールを受け付けなかった。 */
export class MailError extends Schema.TaggedError<MailError>()('MailError', {
  cause: Schema.Defect(),
}) {}

/**
 * ログイン中のユーザーからのリクエストではない、または本人であることを示すもの（パスワード、
 * ログインの 2 段階目のコード、メールのリンクのトークン）が通らなかった（401）。
 */
export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  'UnauthorizedError',
  { message: Schema.String },
) {}

/** ログインはしているが、その操作のためにさらに求めるコードが正しくない（403）。 */
export class ForbiddenError extends Schema.TaggedError<ForbiddenError>()('ForbiddenError', {
  message: Schema.String,
}) {}

/**
 * リクエストがいまの状態に合わない（409）。その値はすでに登録されている、または前の手順が
 * 済んでいない。
 */
export class ConflictError extends Schema.TaggedError<ConflictError>()('ConflictError', {
  message: Schema.String,
}) {}

/**
 * 試行が多すぎるので、しばらく受け付けない（429）。間違ったコードが続いて 2 段階目をロックして
 * いるか、同じアドレスへのログインの試行が 1 分間の回数を超えた。`retryAfter` は待つ秒数。
 */
export class TooManyRequestsError extends Schema.TaggedError<TooManyRequestsError>()(
  'TooManyRequestsError',
  { retryAfter: Schema.Number },
) {}

/**
 * トークンが検証を通らなかった。`reason` で、期限切れ（普通に起こる）と不正（署名・発行者・
 * audience・type の不一致、または失効したログイン）を見分ける。クライアントには見せない。どちらも
 * 401 になる。
 */
export class InvalidTokenError extends Schema.TaggedError<InvalidTokenError>()(
  'InvalidTokenError',
  { reason: Schema.Literals(['expired', 'invalid']) },
) {}
