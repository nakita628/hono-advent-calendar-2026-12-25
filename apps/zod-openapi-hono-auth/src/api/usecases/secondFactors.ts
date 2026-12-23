import {
  REFRESH_TOKEN_FAMILY_MAX_AGE,
  REFRESH_TOKEN_MAX_AGE,
  SECOND_FACTOR_LOCK_SECONDS,
  SECOND_FACTOR_MAX_FAILURES,
} from '@/api/constants'
import * as RefreshTokenDomain from '@/api/domain'
import * as TotpDomain from '@/api/domain'
import {
  ConflictError,
  ForbiddenError,
  InvalidTokenError,
  TooManyRequestsError,
  UnauthorizedError,
  UniqueConstraintError,
} from '@/api/errors'
import * as JwtService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as TotpService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTotpService from '@/api/services'

type VerifySecondFactorInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード */
  readonly code: string
  /** 現在時刻 */
  readonly now: Date
}

/**
 * 2 段階目のコードを確かめる。認証アプリの 6 桁の数字か、リカバリーコード。
 *
 * 間違ったコードは数える。`SECOND_FACTOR_LOCK_SECONDS` のうちに `SECOND_FACTOR_MAX_FAILURES` 回
 * 間違えると、いちばん古いものが数えられなくなるまで、何も確かめない。6 桁の数字は、試し
 * 続ければ当てられるため。どの試行も、コードを見る前に数える。こうすると、同時に届いた試行にも
 * 上限が効く。正しいコードは数え直しにする。認証アプリのコードが使えるのは 1 回だけ（時間
 * ステップを保存する）。リカバリーコードは使うと削除する。
 *
 * @returns `{ type: 'verified' }`、`{ type: 'wrong' }`、または 2 段階認証が無効なら
 *   `{ type: 'off' }`
 * @throws 2 段階目がロックされていれば TooManyRequestsError を投げる。ほかに DatabaseError
 */
async function verifySecondFactor(input: VerifySecondFactorInput) {
  const factor = await UserTotpService.readSecondFactor({ userId: input.userId })
  if (factor === undefined) {
    return { type: 'off' } as const
  }
  const lock = TotpDomain.readSecondFactorLock({
    now: input.now,
    failedAt: factor.failedAt,
    maxFailures: SECOND_FACTOR_MAX_FAILURES,
    lockSeconds: SECOND_FACTOR_LOCK_SECONDS,
  })
  if (lock.type === 'locked') {
    throw new TooManyRequestsError({ retryAfter: lock.retryAfter })
  }
  // 試行は、コードを見る前に数える。正しいコードだったら、数えた分を取り消す。間違いだと
  // 分かってから数えると、同時に届いたコードはいくつでも通ってしまう。どれも、ほかのどれかが
  // 書く前の件数を読むため。
  const counted = await UserTotpService.createTotpFailure({
    userId: input.userId,
    now: input.now,
    since: new Date(input.now.getTime() - SECOND_FACTOR_LOCK_SECONDS * 1000),
    maxFailures: SECOND_FACTOR_MAX_FAILURES,
  })
  if (!counted) {
    // ロックを読んだ後で、同時に届いた試行が残りの枠を使い切った。そのロックは、遅くとも
    // 間違ったコードを数える時間が過ぎれば終わる。
    throw new TooManyRequestsError({ retryAfter: SECOND_FACTOR_LOCK_SECONDS })
  }
  const entered = TotpDomain.readSecondFactorCode({ code: input.code })
  if (entered.type === 'recovery') {
    const used = await UserTotpService.deleteRecoveryCode({
      userId: input.userId,
      code: entered.code,
    })
    if (!used) {
      return { type: 'wrong' } as const
    }
    await UserTotpService.deleteTotpFailures({ userId: input.userId })
    return { type: 'verified' } as const
  }
  const counter = await TotpService.verifyTotpCode({
    userId: input.userId,
    encryptedSecret: factor.encryptedSecret,
    code: entered.code,
    now: input.now,
    afterCounter: factor.lastCounter,
  })
  if (counter === undefined) {
    return { type: 'wrong' } as const
  }
  const used = await useTotpCode({ userId: input.userId, counter, now: input.now })
  if (!used) {
    return { type: 'wrong' } as const
  }
  await UserTotpService.deleteTotpFailures({ userId: input.userId })
  return { type: 'verified' } as const
}

type UseTotpCodeInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 正しいと分かったコードの時間ステップ */
  readonly counter: number
  /** 現在時刻 */
  readonly now: Date
}

/**
 * 正しいと分かった認証アプリのコードを使う（verifySecondFactor の一部）。時間ステップを保存
 * できれば、そのコードはこのリクエストのもの。同じコードが同時に 2 つ届くと、どちらも正しいと
 * 判定されるが、2 つ目の挿入は一意制約に当たる。そのコードはもう使われている。
 *
 * @returns コードを使えたかどうか
 */
async function useTotpCode(input: UseTotpCodeInput) {
  try {
    await UserTotpService.createTotpUse(input)
    return true
  } catch (error) {
    if (error instanceof UniqueConstraintError) return false
    throw error
  }
}

type CreateSessionSecondFactorInput = {
  /** 2 段階目のトークンの Cookie の値。無ければ undefined */
  readonly secondFactorToken: string | undefined
  /** 入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード */
  readonly code: string
}

/**
 * ログインの 2 段階目でログインを終える。2 段階目のトークンが、1 段階目（パスワード・GitHub・
 * Google）を通ったのが誰かを表す。コードは、その人がスマートフォン（またはリカバリーコード）を
 * 持っていることを示す。
 *
 * トークンは保存せず、10 分のあいだ有効なまま。それだけでは誰もログインできないし、コードが
 * 使えるのは 1 回だけ。
 *
 * @returns `user`（`id` / `name` / `email` / `totpEnabled`）、`accessToken`、`refreshToken`
 * @throws UnauthorizedError（1 段階目が無い・期限切れ、またはコードが違う）、
 *   TooManyRequestsError（ロック中）、DatabaseError を投げる
 */
export async function createSessionSecondFactor(input: CreateSessionSecondFactorInput) {
  if (input.secondFactorToken === undefined) {
    throw new UnauthorizedError('ログインし直してください。')
  }
  const claims = await readSecondFactorTokenClaims({ token: input.secondFactorToken })
  if (claims === undefined) {
    throw new UnauthorizedError('ログインし直してください。')
  }
  const user = await UserService.readUserById({ userId: claims.userId })
  if (user === undefined) {
    throw new UnauthorizedError('ログインし直してください。')
  }
  const now = new Date()
  const checked = await verifySecondFactor({ userId: claims.userId, code: input.code, now })
  if (checked.type === 'off') {
    throw new UnauthorizedError('ログインし直してください。')
  }
  if (checked.type === 'wrong') {
    throw new UnauthorizedError('コードが違います。')
  }
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = await RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = await JwtService.signAccessToken({ userId: user.id })
  const refreshToken = await JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { user, accessToken, refreshToken }
}

type ReadSecondFactorTokenClaimsInput = {
  /** 2 段階目のトークンの Cookie の値 */
  readonly token: string
}

/**
 * 2 段階目のトークンのクレームを読む（createSessionSecondFactor の一部）。トークンが検証を
 * 通らなければ undefined を返す。その場合、1 段階目を通ったとは言えない。
 */
async function readSecondFactorTokenClaims(input: ReadSecondFactorTokenClaimsInput) {
  try {
    return await JwtService.verifySecondFactorToken({ token: input.token })
  } catch (error) {
    if (error instanceof InvalidTokenError) return undefined
    throw error
  }
}

type CreateTotpInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
}

/**
 * 2 段階認証の設定を始める。認証アプリに入れる秘密を発行する。まだ何も有効にならない。秘密は、
 * 認証アプリのコードで確かめる（`updateTotp`）まで待つ（10 分）。もう一度始めると、秘密は
 * 新しいものに置き換わる。
 *
 * @returns `secret`（手で入力する base32）と `uri`（QR コードにして見せる鍵 URI）
 * @throws UnauthorizedError（ユーザーが退会済み）、ConflictError（2 段階認証がすでに有効）、
 *   DatabaseError を投げる
 */
export async function createTotp(input: CreateTotpInput) {
  const user = await UserService.readUserById({ userId: input.userId })
  if (user === undefined) {
    throw new UnauthorizedError('ログインしていません。')
  }
  if (user.totpEnabled) {
    throw new ConflictError('2 段階認証はすでに有効です。')
  }
  const created = await TotpService.createTotpSecret({ userId: input.userId, email: user.email })
  const now = new Date()
  await UserTotpService.createTotpTmp({
    userId: input.userId,
    encryptedSecret: created.encryptedSecret,
    now,
    expiresAt: new Date(now.getTime() + 60 * 10 * 1000),
  })
  return { secret: created.secret, uri: created.uri }
}

type UpdateTotpInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
  /** 認証アプリが新しい秘密に対して表示している 6 桁の数字 */
  readonly code: string
}

/**
 * 認証アプリのコードで設定を確かめ、2 段階認証を有効にし、リカバリーコードを発行する。
 * リカバリーコードを返すのは 1 回だけ。保存するのはハッシュだけ。
 *
 * @returns `recoveryCodes`（10 個のコード。見せるのは 1 回だけ）
 * @throws ConflictError（進行中の設定が無い、またはすでに有効）、ForbiddenError（コードが
 *   違う）、DatabaseError を投げる
 */
export async function updateTotp(input: UpdateTotpInput) {
  const now = new Date()
  const tmp = await UserTotpService.readTotpTmp({ userId: input.userId, now })
  if (tmp === undefined) {
    throw new ConflictError('進行中の設定がありません。もう一度始めてください。')
  }
  const counter = await TotpService.verifyTotpCode({
    userId: input.userId,
    encryptedSecret: tmp.encryptedSecret,
    code: input.code,
    now,
    afterCounter: undefined,
  })
  if (counter === undefined) {
    throw new ForbiddenError('コードが違います。')
  }
  const recoveryCodes = TotpService.createRecoveryCodes()
  await registerTotp({
    userId: input.userId,
    encryptedSecret: tmp.encryptedSecret,
    counter,
    recoveryCodes,
    now,
  })
  return { recoveryCodes }
}

type RegisterTotpInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 設定の、暗号化した TOTP の秘密（JWE） */
  readonly encryptedSecret: string
  /** 設定を確かめたコードの時間ステップ */
  readonly counter: number
  /** 発行するリカバリーコード */
  readonly recoveryCodes: readonly string[]
  /** 現在時刻 */
  readonly now: Date
}

/**
 * 確かめ終えた秘密を保存する（updateTotp の一部）。同時に届いた 2 つ目のリクエストは
 * `user_totp` の主キーに当たる。2 段階認証は、1 つ目のリクエストがもう有効にしている。
 */
async function registerTotp(input: RegisterTotpInput) {
  try {
    await UserTotpService.createTotp(input)
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new ConflictError('2 段階認証はすでに有効です。')
    }
    throw error
  }
}

type DeleteTotpInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
  /** 入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード */
  readonly code: string
}

/**
 * 2 段階認証を無効にする。ログインしているだけでは足りず、認証アプリのコードかリカバリー
 * コードを求める。ほかの人の手に渡ったログインでは、2 段階目を外せない。
 *
 * @throws ConflictError（有効ではない）、ForbiddenError（コードが違う）、
 *   TooManyRequestsError（ロック中）、DatabaseError を投げる
 */
export async function deleteTotp(input: DeleteTotpInput) {
  const now = new Date()
  const checked = await verifySecondFactor({ userId: input.userId, code: input.code, now })
  if (checked.type === 'off') {
    throw new ConflictError('2 段階認証は有効ではありません。')
  }
  if (checked.type === 'wrong') {
    throw new ForbiddenError('コードが違います。')
  }
  await UserTotpService.deleteTotp({ userId: input.userId })
}
