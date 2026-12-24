import * as z from 'zod'

// API の失敗を値で表す。ここにあるものは投げない。失敗しうる関数は `Result`（neverthrow）を返し、
// どの失敗で終わりうるかが型に現れる。
//
// 失敗はただのオブジェクトで、`type` で見分ける。型は 1 つも宣言しない。下の関数はどれも
// `{ type: '…' } as const` を返し、TypeScript がそのリテラル型を service から usecase へと運ぶ。
// handler には、自分の usecase が返しうる失敗がちょうど見えていて、`switch` でそれぞれを応答に
// 直す。どれかを忘れた `switch` は、コンパイラが通さない。

// ---------------------------------------------------------------------------
// ドメインのエラー。サービスの規則の一部で、（HTTP ではなく）ドメインの言葉で書く。作るのは
// usecase で、それぞれをどの応答にするかは handler とミドルウェアが決める。
// ---------------------------------------------------------------------------

/**
 * メールアドレスは、登録済みのユーザーのもの。
 *
 * @returns エラーの値
 * @example
 * emailAlreadyRegistered()
 * // => { type: 'EmailAlreadyRegistered' }
 */
export const emailAlreadyRegistered = () => ({ type: 'EmailAlreadyRegistered' }) as const

/**
 * ログインのメールアドレスかパスワードが違う。どちらなのかは伝えない。
 *
 * @returns エラーの値
 * @example
 * invalidCredentials()
 * // => { type: 'InvalidCredentials' }
 */
export const invalidCredentials = () => ({ type: 'InvalidCredentials' }) as const

const TooManyLoginAttemptsInput = z
  .object({
    retryAfter: z.number().meta({
      description: 'また試せるようになるまでの秒数',
      example: 60,
    }),
  })
  .readonly()
  .meta({ description: 'TooManyLoginAttempts エラーを作るための入力' })

/**
 * 同じアドレスへのログインの試行が多すぎる。しばらくの間、正しいパスワードも含めて何も見ない。
 *
 * @param input.retryAfter - また試せるようになるまでの秒数
 * @returns エラーの値
 * @example
 * tooManyLoginAttempts({ retryAfter: 60 })
 * // => { type: 'TooManyLoginAttempts', retryAfter: 60 }
 */
export const tooManyLoginAttempts = (input: z.infer<typeof TooManyLoginAttemptsInput>) =>
  ({ type: 'TooManyLoginAttempts', retryAfter: input.retryAfter }) as const

/**
 * 同じ宛先へのメールが多すぎるので、送らなかった。頼んだ人には伝えない。
 *
 * @returns エラーの値
 * @example
 * tooManyMails()
 * // => { type: 'TooManyMails' }
 */
export const tooManyMails = () => ({ type: 'TooManyMails' }) as const

/**
 * この ID の有効なユーザーがいない。退会している。
 *
 * @returns エラーの値
 * @example
 * userNotFound()
 * // => { type: 'UserNotFound' }
 */
export const userNotFound = () => ({ type: 'UserNotFound' }) as const

const InvalidTokenInput = z
  .object({
    reason: z.enum(['expired', 'invalid']).meta({
      description:
        '`expired` は有効期限を過ぎたトークン（普通に起こる）。`invalid` は、署名・発行者・受け手・種類が違うトークン、終わったログインのトークン、1 段階目のトークンが無い 2 段階目',
      example: 'expired',
    }),
  })
  .readonly()
  .meta({ description: 'InvalidToken エラーを作るための入力' })

/**
 * アクセストークン・リフレッシュトークン・2 段階目のトークンのどれかが検証を通らなかった。
 *
 * @param input.reason - `expired` か `invalid`
 * @returns エラーの値
 * @example
 * invalidToken({ reason: 'expired' })
 * // => { type: 'InvalidToken', reason: 'expired' }
 */
export const invalidToken = (input: z.infer<typeof InvalidTokenInput>) =>
  ({ type: 'InvalidToken', reason: input.reason }) as const

const RefreshTokenReusedInput = z
  .object({
    userId: z
      .string()
      .meta({ description: 'トークンが指すユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    familyId: z.string().meta({
      description: '終わらせたログイン（リフレッシュトークンの系列）の ID',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'RefreshTokenReused エラーを作るための入力' })

/**
 * 置き換え済みのリフレッシュトークンがまた提示された。コピーされている。そのトークンが属する
 * ログインは、もう終わらせてある。ID はログに出すためのもの。
 *
 * @param input.userId - トークンが指すユーザーの ID
 * @param input.familyId - 終わらせたログインの ID
 * @returns エラーの値
 * @example
 * refreshTokenReused({ userId: 'tz4a98xxat96iws9zmbrgj3a', familyId: 'rf9a2b3c4d5e6f7g8h9i0j1k' })
 * // => { type: 'RefreshTokenReused', userId: 'tz4a98xxat96iws9zmbrgj3a', familyId: 'rf9a2b3c4d5e6f7g8h9i0j1k' }
 */
export const refreshTokenReused = (input: z.infer<typeof RefreshTokenReusedInput>) =>
  ({ type: 'RefreshTokenReused', userId: input.userId, familyId: input.familyId }) as const

/**
 * 認可リクエストのコールバックが、このブラウザが始めたものではない。
 *
 * @returns エラーの値
 * @example
 * oauthCallbackRejected()
 * // => { type: 'OauthCallbackRejected' }
 */
export const oauthCallbackRejected = () => ({ type: 'OauthCallbackRejected' }) as const

/**
 * GitHub / Google のアカウントに、プロバイダーが確認済みのメールアドレスが無い。
 *
 * @returns エラーの値
 * @example
 * emailNotVerified()
 * // => { type: 'EmailNotVerified' }
 */
export const emailNotVerified = () => ({ type: 'EmailNotVerified' }) as const

/**
 * 登録のメールのリンクが通らない。知らない、使用済み、期限切れのどれか。
 *
 * @returns エラーの値
 * @example
 * emailVerificationLinkRejected()
 * // => { type: 'EmailVerificationLinkRejected' }
 */
export const emailVerificationLinkRejected = () =>
  ({ type: 'EmailVerificationLinkRejected' }) as const

/**
 * パスワード再設定のメールのリンクが通らない。知らない、使用済み、期限切れ、またはユーザーが
 * 退会している。
 *
 * @returns エラーの値
 * @example
 * passwordResetLinkRejected()
 * // => { type: 'PasswordResetLinkRejected' }
 */
export const passwordResetLinkRejected = () => ({ type: 'PasswordResetLinkRejected' }) as const

/**
 * 2 段階目のコードが違う。認証アプリがいま表示していない 6 桁の数字（または使用済みの数字）か、その
 * ユーザーの未使用のものではないリカバリーコード。
 *
 * @returns エラーの値
 * @example
 * invalidSecondFactorCode()
 * // => { type: 'InvalidSecondFactorCode' }
 */
export const invalidSecondFactorCode = () => ({ type: 'InvalidSecondFactorCode' }) as const

const SecondFactorLockedInput = z
  .object({
    retryAfter: z.number().meta({
      description: 'またコードを見るようになるまでの残り秒数',
      example: 300,
    }),
  })
  .readonly()
  .meta({ description: 'SecondFactorLocked エラーを作るための入力' })

/**
 * 間違ったコードが多すぎて、ユーザーの 2 段階目がロックされている。ロックが終わるまで、正しい
 * コードも含めて何も見ない。
 *
 * @param input.retryAfter - またコードを見るようになるまでの残り秒数
 * @returns エラーの値
 * @example
 * secondFactorLocked({ retryAfter: 300 })
 * // => { type: 'SecondFactorLocked', retryAfter: 300 }
 */
export const secondFactorLocked = (input: z.infer<typeof SecondFactorLockedInput>) =>
  ({ type: 'SecondFactorLocked', retryAfter: input.retryAfter }) as const

/**
 * 有効でなければならないところで、ユーザーの 2 段階認証が無効。通る 2 段階目も、無効にするものも
 * 無い。
 *
 * @returns エラーの値
 * @example
 * twoStepVerificationOff()
 * // => { type: 'TwoStepVerificationOff' }
 */
export const twoStepVerificationOff = () => ({ type: 'TwoStepVerificationOff' }) as const

/**
 * ユーザーの 2 段階認証はすでに有効なので、もう一度は設定できない。
 *
 * @returns エラーの値
 * @example
 * twoStepVerificationAlreadyOn()
 * // => { type: 'TwoStepVerificationAlreadyOn' }
 */
export const twoStepVerificationAlreadyOn = () =>
  ({ type: 'TwoStepVerificationAlreadyOn' }) as const

/**
 * ユーザーに、確かめる 2 段階認証の設定が無い。始めていないか、期限が切れている。
 *
 * @returns エラーの値
 * @example
 * totpSetupNotFound()
 * // => { type: 'TotpSetupNotFound' }
 */
export const totpSetupNotFound = () => ({ type: 'TotpSetupNotFound' }) as const

// ---------------------------------------------------------------------------
// インフラのエラー。API の外にあるものの応答のうち、usecase が対処しなければならないもの。作るのは
// service。制約の 2 つのエラーは handler まで届かない。usecase がドメインでの意味を与える。
// ---------------------------------------------------------------------------

/**
 * 挿入が一意制約に当たった。その値はすでにある。
 *
 * @returns エラーの値
 * @example
 * uniqueConstraintError()
 * // => { type: 'UniqueConstraintError' }
 */
export const uniqueConstraintError = () => ({ type: 'UniqueConstraintError' }) as const

/**
 * 挿入が外部キー制約に当たった。指している行がもう無い。
 *
 * @returns エラーの値
 * @example
 * foreignKeyConstraintError()
 * // => { type: 'ForeignKeyConstraintError' }
 */
export const foreignKeyConstraintError = () => ({ type: 'ForeignKeyConstraintError' }) as const

const DatabaseErrorInput = z
  .object({
    cause: z
      .unknown()
      .meta({ description: 'データベースのクライアントが投げたもの。ログにだけ使う' }),
  })
  .readonly()
  .meta({ description: 'DatabaseError を作るための入力' })

/**
 * データベースの読み書きに失敗した。
 *
 * @param input.cause - データベースのクライアントが投げたもの。ログにだけ使う
 * @returns エラーの値
 * @example
 * databaseError({ cause: new Error('D1_ERROR: no such table: users') })
 * // => { type: 'DatabaseError', cause: Error('D1_ERROR: no such table: users') }
 */
export const databaseError = (input: z.infer<typeof DatabaseErrorInput>) =>
  ({ type: 'DatabaseError', cause: input.cause }) as const

const OauthProviderErrorInput = z
  .object({
    cause: z.unknown().meta({
      description: '応答のステータス、または `fetch` が投げたもの。ログにだけ使う',
    }),
  })
  .readonly()
  .meta({ description: 'OauthProviderError を作るための入力' })

/**
 * GitHub または Google が想定どおりに応答しなかった。
 *
 * @param input.cause - 応答のステータス、または `fetch` が投げたもの。ログにだけ使う
 * @returns エラーの値
 * @example
 * oauthProviderError({ cause: 'GET /user: 401' })
 * // => { type: 'OauthProviderError', cause: 'GET /user: 401' }
 */
export const oauthProviderError = (input: z.infer<typeof OauthProviderErrorInput>) =>
  ({ type: 'OauthProviderError', cause: input.cause }) as const

const MailErrorInput = z
  .object({
    cause: z.unknown().meta({
      description: 'Resend が返したエラー、またはリクエストが投げたもの。ログにだけ使う',
    }),
  })
  .readonly()
  .meta({ description: 'MailError を作るための入力' })

/**
 * メールを Resend に渡せなかった。
 *
 * @param input.cause - Resend が返したエラー、またはリクエストが投げたもの。ログにだけ使う
 * @returns エラーの値
 * @example
 * mailError({ cause: { name: 'validation_error', message: 'Invalid `from` field.' } })
 * // => { type: 'MailError', cause: { name: 'validation_error', message: 'Invalid `from` field.' } }
 */
export const mailError = (input: z.infer<typeof MailErrorInput>) =>
  ({ type: 'MailError', cause: input.cause }) as const
