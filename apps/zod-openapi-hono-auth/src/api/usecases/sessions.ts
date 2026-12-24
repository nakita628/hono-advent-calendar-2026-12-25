import {
  REFRESH_TOKEN_FAMILY_MAX_AGE,
  REFRESH_TOKEN_MAX_AGE,
  REFRESH_TOKEN_REUSE_GRACE,
} from '@/api/constants'
import * as RefreshTokenDomain from '@/api/domain'
import {
  ForeignKeyConstraintError,
  InvalidTokenError,
  TooManyRequestsError,
  UnauthorizedError,
} from '@/api/errors'
import * as JwtService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RateLimitService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'

type CreateSessionInput = {
  /** メールアドレス。前後の空白を除き、小文字にしたもの */
  readonly email: string
  /** ログインで入力された平文のパスワード */
  readonly password: string
  /** ログインに使ったブラウザの User-Agent。送ってこなければ undefined */
  readonly userAgent: string | undefined
}

/**
 * メールアドレスとパスワードでログインする。
 *
 * 未登録のアドレスと間違ったパスワードは、同じエラーになり、同じ時間がかかる（アドレスが
 * 未登録でもパスワードを 1 回ハッシュ化する）。メッセージからも応答時間からも、アドレスが
 * 登録されているかどうかは分からない。
 *
 * パスワードを確かめる前に、試行をアドレスごとに数える。総当たりを止めるためで、多すぎる試行は、
 * 正しいパスワードでも受け付けない。GitHub や Google でのログインと、パスワードの再設定は止まらない
 * ので、誰かに試行を繰り返されても、持ち主が締め出されたままにはならない。
 *
 * ユーザーが 2 段階認証を有効にしていれば、まだログインにはならない。代わりに 2 段階目の
 * トークンを返し、`createSessionSecondFactor` がそれと認証アプリのコードでログインを終える。
 *
 * @returns `{ type: 'session', user, accessToken, refreshToken }`、または 2 段階目が残っている
 *   なら `{ type: 'second-factor', secondFactor, secondFactorToken }`
 * @throws アドレスまたはパスワードが違えば UnauthorizedError、試行が多すぎれば
 *   TooManyRequestsError を投げる。ほかに DatabaseError
 */
export async function createSession(input: CreateSessionInput) {
  const allowed = await RateLimitService.countLoginAttempt({ email: input.email })
  if (!allowed) {
    // 数えるのは 1 分ごと（cloudflare.config.ts の LOGIN_RATE_LIMITER）。
    throw new TooManyRequestsError({ retryAfter: 60 })
  }
  const login = await UserService.readLoginByEmail({ email: input.email })
  if (login === undefined) {
    await PasswordService.hashPassword({ password: input.password })
    throw new UnauthorizedError('メールアドレスまたはパスワードが違います。')
  }
  const matches = await PasswordService.verifyPassword({
    password: input.password,
    hashedPassword: login.hashedPassword,
  })
  if (!matches) {
    throw new UnauthorizedError('メールアドレスまたはパスワードが違います。')
  }
  if (login.totpEnabled) {
    const secondFactorToken = await JwtService.signSecondFactorToken({ userId: login.id })
    return { type: 'second-factor', secondFactor: 'totp', secondFactorToken } as const
  }
  const now = new Date()
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = await RefreshTokenService.createRefreshTokenFamily({
    userId: login.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = await JwtService.signAccessToken({
    userId: login.id,
    deviceId: family.familyId,
  })
  const refreshToken = await JwtService.signRefreshToken({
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
}

type RefreshSessionInput = {
  /** リフレッシュトークンの Cookie の値 */
  readonly refreshToken: string
}

/**
 * リフレッシュトークンでログインを続ける。新しいアクセストークンを発行し、リフレッシュ
 * トークンを置き換える（ローテーション）。アクセストークンが無い、または期限切れのときに
 * auth ミドルウェアが呼ぶので、ブラウザが自分でトークンを更新することはない。
 *
 * リフレッシュトークンは 1 度だけ使える。すでに置き換えられたトークンが提示されたら、
 * コピーされたということなので、ログイン全体を失効させる。盗んだ者もユーザーも、ログイン
 * し直すことになる。例外は直前に置き換えられたトークンだけ。同時に送られたリクエストは同じ
 * トークンを持っているので、どれにも後継のトークンを返す。
 *
 * @returns `userId`、`deviceId`（この端末の ID）、`accessToken`、`refreshToken`
 * @throws トークンでログインを続けられなければ InvalidTokenError を投げる。ほかに DatabaseError
 */
export async function refreshSession(input: RefreshSessionInput) {
  const claims = await JwtService.verifyRefreshToken({ token: input.refreshToken })
  const now = new Date()
  const family = await RefreshTokenService.readRefreshTokenFamily(claims)
  const decision = RefreshTokenDomain.readRefreshDecision({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    grace: REFRESH_TOKEN_REUSE_GRACE,
    family,
  })
  if (decision.type === 'reuse') {
    console.warn('リフレッシュトークンの再利用を検知', {
      userId: claims.userId,
      familyId: claims.familyId,
    })
    await RefreshTokenService.deleteRefreshTokenFamily({
      userId: claims.userId,
      familyId: claims.familyId,
    })
    throw new InvalidTokenError({ reason: 'invalid' })
  }
  if (decision.type === 'revoked') {
    throw new InvalidTokenError({ reason: 'invalid' })
  }
  if (decision.type === 'expired') {
    throw new InvalidTokenError({ reason: 'expired' })
  }
  if (decision.type === 'grace') {
    // 同時に送られたリクエストは同じトークンを持っている。どれにも後継のトークンを返し、もう一度
    // ローテーションはしない。
    const accessToken = await JwtService.signAccessToken({
      userId: claims.userId,
      deviceId: claims.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: claims.userId,
      familyId: claims.familyId,
      tokenId: decision.next.tokenId,
      issuedAt: decision.next.createdAt,
      expiresAt: decision.next.expiresAt,
    })
    return { userId: claims.userId, deviceId: claims.familyId, accessToken, refreshToken }
  }
  try {
    const next = await RefreshTokenService.createRotatedRefreshToken({
      familyId: claims.familyId,
      previousTokenId: claims.tokenId,
      now,
      expiresAt: decision.expiresAt,
    })
    if (next === undefined) {
      throw new InvalidTokenError({ reason: 'invalid' })
    }
    const accessToken = await JwtService.signAccessToken({
      userId: claims.userId,
      deviceId: claims.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: claims.userId,
      familyId: claims.familyId,
      tokenId: next.tokenId,
      issuedAt: next.createdAt,
      expiresAt: next.expiresAt,
    })
    return { userId: claims.userId, deviceId: claims.familyId, accessToken, refreshToken }
  } catch (error) {
    // 読み取りと書き込みの間にログインが終わった（ログアウト）。そのトークンはもう有効ではない。
    if (error instanceof ForeignKeyConstraintError) {
      throw new InvalidTokenError({ reason: 'invalid' })
    }
    throw error
  }
}

type DeleteSessionInput = {
  /** リフレッシュトークンの Cookie の値。無ければ undefined */
  readonly refreshToken: string | undefined
}

/**
 * ログアウトする。リフレッシュトークンが属するログインを終わらせるので、コピーした者が
 * いても、そのトークンはもう使えない。ほかの端末のログインは残る。
 *
 * ログアウトは必ず成功する。Cookie が無い、またはトークンが検証を通らない（期限切れや偽造）
 * ときは、終わらせるログインが無い。アクセストークンは見ない。どこにも保存しておらず、
 * 5 分以内に自然に切れる。
 *
 * @throws DatabaseError を投げる
 */
export async function deleteSession(input: DeleteSessionInput) {
  if (input.refreshToken === undefined) return
  try {
    const claims = await JwtService.verifyRefreshToken({ token: input.refreshToken })
    await RefreshTokenService.deleteRefreshTokenFamily({
      userId: claims.userId,
      familyId: claims.familyId,
    })
  } catch (error) {
    // 検証を通らないトークンはどのログインも指さないので、終わらせるものが無い。
    if (!(error instanceof InvalidTokenError)) throw error
  }
}
