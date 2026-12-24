import { DateTime, Effect, Result } from 'effect'
import * as z from 'zod'

import {
  REFRESH_TOKEN_FAMILY_MAX_AGE,
  REFRESH_TOKEN_MAX_AGE,
  REFRESH_TOKEN_REUSE_GRACE,
} from '@/api/constants'
import * as RefreshTokenDomain from '@/api/domain'
import { InvalidTokenError, TooManyRequestsError, UnauthorizedError } from '@/api/errors'
import * as JwtService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RateLimitService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'

const CreateSessionInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: 'メールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
    password: z.string().brand<'Password'>().meta({
      description: 'ログインで入力された平文のパスワード',
      example: 'correct horse battery staple',
    }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: 'メールアドレスとパスワードでログインするための入力' })

/**
 * メールアドレスとパスワードでログインする。2 段階認証が有効なユーザーにとって、これは
 * 1 段階目でしかない。まだ誰もログインしておらず、返すのは 2 段階目のトークン。
 *
 * 未登録のアドレスと間違ったパスワードは、同じエラーになり、同じ時間がかかる。`verifyPassword` は
 * どちらの場合も呼び、ハッシュが無いときも本物の照合と同じ時間を使う。メッセージからも
 * 応答時間からも、アドレスが登録されているかどうかは分からない。
 *
 * パスワードを確かめる前に、試行をアドレスごとに数える。総当たりを止めるためで、多すぎる試行は、
 * 正しいパスワードでも受け付けない。GitHub や Google でのログインと、パスワードの再設定は止まらない
 * ので、誰かに試行を繰り返されても、持ち主が締め出されたままにはならない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createSession
 *   participant X as RateLimitService
 *   participant S as UserService（D1）
 *   participant P as PasswordService
 *   participant D as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>X: countLoginAttempt
 *   opt 試行が多すぎる
 *     X-->>U: false
 *     U-->>U: TooManyRequestsError
 *   end
 *   U->>S: readLoginByEmail
 *   S-->>U: user と hashedPassword（未登録のアドレス、退会したユーザー、パスワードのログインが無ければ undefined）
 *   U->>P: verifyPassword
 *   alt 見つからない、またはパスワードが違う
 *     P-->>U: false
 *     U-->>U: UnauthorizedError
 *   else パスワードが正しく、2 段階認証が有効
 *     P-->>U: true
 *     U->>J: signSecondFactorToken
 *     J-->>U: secondFactorToken（まだログインしていない）
 *   else パスワードが正しい
 *     P-->>U: true
 *     U->>D: makeRefreshTokenFamilyExpiry
 *     D-->>U: familyExpiresAt, expiresAt
 *     U->>R: createRefreshTokenFamily
 *     R-->>U: familyId, tokenId
 *     U->>J: signAccessToken
 *     U->>J: signRefreshToken
 *     J-->>U: accessToken, refreshToken
 *   end
 * ```
 *
 * @param input.email - メールアドレス（前後の空白を除き、小文字にしたもの）
 * @param input.password - ログインで入力された平文のパスワード
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @returns `{ type: 'session', user, accessToken, refreshToken }`、または 2 段階目が残っているなら
 * `{ type: 'second-factor', secondFactor, secondFactorToken }`。アドレスまたはパスワードが
 * 違えば UnauthorizedError、試行が多すぎれば TooManyRequestsError、それ以外の失敗は DatabaseError
 */
export const createSession = Effect.fn('createSession')(function* (
  input: z.infer<typeof CreateSessionInput>,
) {
  const allowed = yield* RateLimitService.countLoginAttempt({ email: input.email })
  if (!allowed) {
    // 数えるのは 1 分ごと（cloudflare.config.ts の LOGIN_RATE_LIMITER）。
    return yield* new TooManyRequestsError({ retryAfter: 60 })
  }
  const login = yield* UserService.readLoginByEmail({ email: input.email })
  const matches = yield* PasswordService.verifyPassword({
    password: input.password,
    hashedPassword: login?.hashedPassword,
  })
  if (login === undefined || !matches) {
    return yield* new UnauthorizedError({ message: 'メールアドレスまたはパスワードが違います。' })
  }
  if (login.totpEnabled) {
    const secondFactorToken = yield* JwtService.signSecondFactorToken({ userId: login.id })
    return { type: 'second-factor', secondFactor: 'totp', secondFactorToken } as const
  }
  const now = yield* DateTime.nowAsDate
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = yield* RefreshTokenService.createRefreshTokenFamily({
    userId: login.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = yield* JwtService.signAccessToken({
    userId: login.id,
    deviceId: family.familyId,
  })
  const refreshToken = yield* JwtService.signRefreshToken({
    userId: login.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return {
    type: 'session',
    user: { id: login.id, name: login.name, email: login.email, totpEnabled: login.totpEnabled },
    accessToken,
    refreshToken,
  } as const
})

const RefreshSessionInput = z
  .object({
    refreshToken: z.string().meta({
      description: 'リフレッシュトークンの Cookie の値',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: 'リフレッシュトークンでログインを続けるための入力' })

/**
 * リフレッシュトークンでログインを続ける。新しいアクセストークンを発行し、リフレッシュトークンを
 * 置き換える（ローテーション）。アクセストークンが無い、または期限切れのときに auth ミドルウェアが
 * 呼ぶので、ブラウザが自分でトークンを更新することはない。
 *
 * リフレッシュトークンは 1 度だけ使える。すでに置き換えられたトークンが提示されたら、コピーされたと
 * いうことなので、ログイン全体を失効させる。盗んだ者もユーザーも、ログインし直すことになる。例外は
 * 直前に置き換えられたトークンだけ。同時に送られたリクエストは同じトークンを持っているので、
 * どれにも後継のトークンを返す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as refreshSession
 *   participant J as JwtService
 *   participant R as RefreshTokenService（D1）
 *   participant D as RefreshTokenDomain
 *   U->>J: verifyRefreshToken
 *   J-->>U: userId, familyId, tokenId（失敗なら InvalidTokenError）
 *   U->>R: readRefreshTokenFamily
 *   R-->>U: 系列と、トークンとその後継
 *   U->>D: readRefreshDecision
 *   alt 再利用（置き換えから時間がたった、または 2 度置き換えられた）
 *     D-->>U: reuse
 *     U->>R: deleteRefreshTokenFamily
 *     U-->>U: InvalidTokenError
 *   else ログインがもう無い / 期限切れ
 *     D-->>U: revoked / expired
 *     U-->>U: InvalidTokenError
 *   else 猶予（直前に置き換えられた）
 *     D-->>U: grace, 後継のトークン
 *   else ローテーション（現在のトークン）
 *     D-->>U: rotate, expiresAt
 *     U->>R: createRotatedRefreshToken
 *     R-->>U: 後継のトークン
 *     Note over U: ForeignKeyConstraintError（その間にログインが終わった）: InvalidTokenError
 *   end
 *   U->>J: signAccessToken
 *   U->>J: signRefreshToken
 *   J-->>U: accessToken, refreshToken（後継のトークンから署名）
 * ```
 *
 * @param input.refreshToken - リフレッシュトークンの Cookie の値
 * @returns `userId`（`UserId` のブランド付き）、`deviceId`（この端末の ID。`DeviceId` のブランド付き）、
 * `accessToken`、`refreshToken`。トークンでログインを続けられなければ InvalidTokenError、それ以外の
 * 失敗は DatabaseError
 */
export const refreshSession = Effect.fn('refreshSession')(function* (
  input: z.infer<typeof RefreshSessionInput>,
) {
  const claims = yield* JwtService.verifyRefreshToken({ token: input.refreshToken })
  const now = yield* DateTime.nowAsDate
  const family = yield* RefreshTokenService.readRefreshTokenFamily(claims)
  const decision = RefreshTokenDomain.readRefreshDecision({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    grace: REFRESH_TOKEN_REUSE_GRACE,
    family,
  })
  if (decision.type === 'reuse') {
    yield* Effect.logWarning('リフレッシュトークンの再利用を検知', {
      userId: claims.userId,
      familyId: claims.familyId,
    })
    yield* RefreshTokenService.deleteRefreshTokenFamily({
      userId: claims.userId,
      familyId: claims.familyId,
    })
    return yield* new InvalidTokenError({ reason: 'invalid' })
  }
  if (decision.type === 'revoked') {
    return yield* new InvalidTokenError({ reason: 'invalid' })
  }
  if (decision.type === 'expired') {
    return yield* new InvalidTokenError({ reason: 'expired' })
  }
  if (decision.type === 'grace') {
    // 同時に送られたリクエストは同じトークンを持っている。どれにも後継のトークンを返し、もう一度
    // ローテーションはしない。
    const accessToken = yield* JwtService.signAccessToken({
      userId: claims.userId,
      deviceId: claims.familyId,
    })
    const refreshToken = yield* JwtService.signRefreshToken({
      userId: claims.userId,
      familyId: claims.familyId,
      tokenId: decision.next.tokenId,
      issuedAt: decision.next.createdAt,
      expiresAt: decision.next.expiresAt,
    })
    return { userId: claims.userId, deviceId: claims.familyId, accessToken, refreshToken } as const
  }
  const rotated = yield* Effect.result(
    RefreshTokenService.createRotatedRefreshToken({
      familyId: claims.familyId,
      previousTokenId: claims.tokenId,
      now,
      expiresAt: decision.expiresAt,
    }),
  )
  if (Result.isFailure(rotated)) {
    // 読み取りと書き込みの間にログインが終わった（ログアウト）。そのトークンはもう有効ではない。
    if (rotated.failure._tag === 'ForeignKeyConstraintError') {
      return yield* new InvalidTokenError({ reason: 'invalid' })
    }
    return yield* rotated.failure
  }
  const next = rotated.success
  if (next === undefined) {
    return yield* new InvalidTokenError({ reason: 'invalid' })
  }
  const accessToken = yield* JwtService.signAccessToken({
    userId: claims.userId,
    deviceId: claims.familyId,
  })
  const refreshToken = yield* JwtService.signRefreshToken({
    userId: claims.userId,
    familyId: claims.familyId,
    tokenId: next.tokenId,
    issuedAt: next.createdAt,
    expiresAt: next.expiresAt,
  })
  return { userId: claims.userId, deviceId: claims.familyId, accessToken, refreshToken } as const
})

const DeleteSessionInput = z
  .object({
    refreshToken: z.string().brand<'RefreshToken'>().optional().meta({
      description: 'リフレッシュトークンの Cookie の値。無ければ undefined',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: 'ログアウトするための入力' })

/**
 * ログアウトする。リフレッシュトークンが属するログインを終わらせるので、コピーした者がいても、その
 * トークンはもう使えない。ほかの端末のログインは残る。
 *
 * ログアウトは必ず成功する。Cookie が無い、またはトークンが検証を通らない（期限切れや偽造）ときは、
 * 終わらせるログインが無い。アクセストークンは見ない。どこにも保存しておらず、5 分以内に自然に
 * 切れる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteSession
 *   participant J as JwtService
 *   participant R as RefreshTokenService（D1）
 *   alt リフレッシュトークンがある
 *     U->>J: verifyRefreshToken
 *     alt 検証を通る
 *       J-->>U: userId, familyId
 *       U->>R: deleteRefreshTokenFamily
 *     else 通らない
 *       J-->>U: InvalidTokenError（終わらせるものが無い）
 *     end
 *   end
 * ```
 *
 * @param input.refreshToken - リフレッシュトークンの Cookie の値。無ければ undefined
 * @returns なし。失敗すると DatabaseError
 */
export const deleteSession = Effect.fn('deleteSession')(function* (
  input: z.infer<typeof DeleteSessionInput>,
) {
  if (input.refreshToken !== undefined) {
    const claims = yield* Effect.result(
      JwtService.verifyRefreshToken({ token: input.refreshToken }),
    )
    if (Result.isSuccess(claims)) {
      yield* RefreshTokenService.deleteRefreshTokenFamily({
        userId: claims.success.userId,
        familyId: claims.success.familyId,
      })
    }
  }
})
