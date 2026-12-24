import { DateTime, Effect, Result } from 'effect'
import * as z from 'zod'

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
  TooManyRequestsError,
  UnauthorizedError,
} from '@/api/errors'
import * as JwtService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as TotpService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTotpService from '@/api/services'

const CreateSessionSecondFactorInput = z
  .object({
    secondFactorToken: z.string().brand<'SecondFactorToken'>().optional().meta({
      description: '2 段階目のトークンの Cookie の値。無ければ undefined',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6IjJmYStqd3QiLCJraWQiOiIxIn0.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
    code: z.string().brand<'SecondFactorCode'>().meta({
      description: '入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード',
      example: '492039',
    }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: '2 段階目でログインを終えるための入力' })

/**
 * ログインの 2 段階目でログインを終える。2 段階目のトークンが、1 段階目（パスワード・GitHub・
 * Google）を通ったのが誰かを表す。コードは、その人がスマートフォン（またはリカバリーコード）を
 * 持っていることを示す。
 *
 * トークンは保存せず、10 分のあいだ有効なまま。それだけでは誰もログインできないし、コードが
 * 使えるのは 1 回だけ（認証アプリのコードは時間ステップを保存し、リカバリーコードは使うと
 * 削除する）。
 *
 * 間違ったコードは数える。`SECOND_FACTOR_LOCK_SECONDS` のうちに `SECOND_FACTOR_MAX_FAILURES` 回間
 * 違えると、いちばん古いものが数えられなくなるまで、何も確かめない。6 桁の数字は、試し続ければ
 * 当てられるため。どの試行も、コードを見る前に数える。こうすると、同時に届いた試行にも上限が効く。
 * 正しいコードは数え直しにする。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createSessionSecondFactor
 *   participant J as JwtService
 *   participant S as UserService（D1）
 *   participant T as UserTotpService（D1）
 *   participant F as TotpDomain
 *   participant C as TotpService
 *   participant D as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   U->>J: verifySecondFactorToken
 *   J-->>U: userId（トークンが無い、または検証を通らなければ UnauthorizedError）
 *   U->>S: readUserById
 *   S-->>U: user（退会済みなら undefined: UnauthorizedError）
 *   U->>T: readSecondFactor
 *   T-->>U: encryptedSecret, lastCounter, failedAt（2 段階認証が無効なら undefined: UnauthorizedError）
 *   U->>F: readSecondFactorLock
 *   F-->>U: open（locked なら TooManyRequestsError）
 *   U->>T: createTotpFailure
 *   T-->>U: 数えた（false なら TooManyRequestsError。同時に届いた試行が残りの枠を使い切った）
 *   U->>F: readSecondFactorCode
 *   alt リカバリーコード
 *     F-->>U: recovery
 *     U->>T: deleteRecoveryCode
 *     T-->>U: 行を削除したかどうか（false なら UnauthorizedError）
 *   else 6 桁の数字
 *     F-->>U: totp
 *     U->>C: verifyTotpCode
 *     C-->>U: 時間ステップ（違う、または使用済みなら undefined: UnauthorizedError）
 *     U->>T: createTotpUse
 *     T-->>U: 完了（同じコードが同時に使われたら UniqueConstraintError: UnauthorizedError）
 *   end
 *   U->>T: deleteTotpFailures
 *   U->>D: makeRefreshTokenFamilyExpiry
 *   D-->>U: familyExpiresAt, expiresAt
 *   U->>R: createRefreshTokenFamily
 *   R-->>U: familyId, tokenId
 *   U->>J: signAccessToken
 *   U->>J: signRefreshToken
 *   J-->>U: accessToken, refreshToken
 * ```
 *
 * @param input.secondFactorToken - 2 段階目のトークンの Cookie の値。無ければ undefined
 * @param input.code - 入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @returns `user`（`id` / `name` / `email` / `totpEnabled`）、`accessToken`、`refreshToken`。
 * 失敗すると UnauthorizedError（1 段階目が無い・期限切れ、またはコードが違う）、
 * TooManyRequestsError（ロック中）、DatabaseError のどれか
 */
export const createSessionSecondFactor = Effect.fn('createSessionSecondFactor')(function* (
  input: z.infer<typeof CreateSessionSecondFactorInput>,
) {
  if (input.secondFactorToken === undefined) {
    return yield* new UnauthorizedError({ message: 'ログインし直してください。' })
  }
  const claims = yield* Effect.result(
    JwtService.verifySecondFactorToken({ token: input.secondFactorToken }),
  )
  if (Result.isFailure(claims)) {
    return yield* new UnauthorizedError({ message: 'ログインし直してください。' })
  }
  const user = yield* UserService.readUserById({ userId: claims.success.userId })
  if (user === undefined) {
    return yield* new UnauthorizedError({ message: 'ログインし直してください。' })
  }
  const now = yield* DateTime.nowAsDate
  const factor = yield* UserTotpService.readSecondFactor({ userId: claims.success.userId })
  if (factor === undefined) {
    return yield* new UnauthorizedError({ message: 'ログインし直してください。' })
  }
  const lock = TotpDomain.readSecondFactorLock({
    now,
    failedAt: factor.failedAt,
    maxFailures: SECOND_FACTOR_MAX_FAILURES,
    lockSeconds: SECOND_FACTOR_LOCK_SECONDS,
  })
  if (lock.type === 'locked') {
    return yield* new TooManyRequestsError({ retryAfter: lock.retryAfter })
  }
  // 試行は、コードを見る前に数える。正しいコードだったら、数えた分を取り消す。間違いだと
  // 分かってから数えると、同時に届いたコードはいくつでも通ってしまう。どれも、ほかのどれかが書く
  // 前の件数を読むため。
  const counted = yield* UserTotpService.createTotpFailure({
    userId: claims.success.userId,
    now,
    since: new Date(now.getTime() - SECOND_FACTOR_LOCK_SECONDS * 1000),
    maxFailures: SECOND_FACTOR_MAX_FAILURES,
  })
  if (!counted) {
    // ロックを読んだ後で、同時に届いた試行が残りの枠を使い切った。そのロックは、遅くとも間違った
    // コードを数える時間が過ぎれば終わる。
    return yield* new TooManyRequestsError({ retryAfter: SECOND_FACTOR_LOCK_SECONDS })
  }
  const entered = TotpDomain.readSecondFactorCode({ code: input.code })
  if (entered.type === 'recovery') {
    const used = yield* UserTotpService.deleteRecoveryCode({
      userId: claims.success.userId,
      code: entered.code,
    })
    if (!used) {
      return yield* new UnauthorizedError({ message: 'コードが違います。' })
    }
  }
  if (entered.type === 'totp') {
    const counter = yield* TotpService.verifyTotpCode({
      userId: claims.success.userId,
      encryptedSecret: factor.encryptedSecret,
      code: entered.code,
      now,
      afterCounter: factor.lastCounter,
    })
    if (counter === undefined) {
      return yield* new UnauthorizedError({ message: 'コードが違います。' })
    }
    const stored = yield* Effect.result(
      UserTotpService.createTotpUse({ userId: claims.success.userId, counter, now }),
    )
    if (Result.isFailure(stored)) {
      // 同じコードが同時に 2 回届き、もう一方のリクエストが使った。
      if (stored.failure._tag === 'UniqueConstraintError') {
        return yield* new UnauthorizedError({ message: 'コードが違います。' })
      }
      return yield* stored.failure
    }
  }
  yield* UserTotpService.deleteTotpFailures({ userId: claims.success.userId })
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = yield* RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = yield* JwtService.signAccessToken({
    userId: user.id,
    deviceId: family.familyId,
  })
  const refreshToken = yield* JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { user, accessToken, refreshToken } as const
})

const CreateTotpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ログイン中のユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
  })
  .readonly()
  .meta({ description: '2 段階認証の設定を始めるための入力' })

/**
 * 2 段階認証の設定を始める。認証アプリに入れる秘密を発行する。まだ何も有効にならない。秘密は、
 * 認証アプリのコードで確かめる（`updateTotp`）まで待つ（10 分）。もう一度始めると、秘密は新しい
 * ものに置き換わる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createTotp
 *   participant S as UserService（D1）
 *   participant T as TotpService
 *   participant R as UserTotpService（D1）
 *   U->>S: readUserById
 *   S-->>U: user（undefined なら UnauthorizedError、すでに有効なら ConflictError）
 *   U->>T: createTotpSecret
 *   T-->>U: secret, uri, encryptedSecret
 *   U->>R: createTotpTmp
 *   R-->>U: 完了
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID
 * @returns `secret`（手で入力する base32）と `uri`（QR コードにして見せる鍵 URI）。ユーザーが
 * 退会済みなら UnauthorizedError、2 段階認証がすでに有効なら ConflictError、それ以外の
 * 失敗は DatabaseError
 */
export const createTotp = Effect.fn('createTotp')(function* (
  input: z.infer<typeof CreateTotpInput>,
) {
  const user = yield* UserService.readUserById({ userId: input.userId })
  if (user === undefined) {
    return yield* new UnauthorizedError({ message: 'ログインしていません。' })
  }
  if (user.totpEnabled) {
    return yield* new ConflictError({ message: '2 段階認証はすでに有効です。' })
  }
  const created = yield* TotpService.createTotpSecret({ userId: input.userId, email: user.email })
  const now = yield* DateTime.nowAsDate
  yield* UserTotpService.createTotpTmp({
    userId: input.userId,
    encryptedSecret: created.encryptedSecret,
    now,
    expiresAt: new Date(now.getTime() + 60 * 10 * 1000),
  })
  return { secret: created.secret, uri: created.uri } as const
})

const UpdateTotpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ログイン中のユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    code: z.string().brand<'TotpCode'>().meta({
      description: '認証アプリが新しい秘密に対して表示している 6 桁の数字',
      example: '492039',
    }),
  })
  .readonly()
  .meta({ description: '2 段階認証の設定を確かめるための入力' })

/**
 * 認証アプリのコードで設定を確かめ、2 段階認証を有効にし、リカバリーコードを発行する。
 * リカバリーコードを返すのは 1 回だけ。保存するのはハッシュだけ。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as updateTotp
 *   participant R as UserTotpService（D1）
 *   participant T as TotpService
 *   U->>R: readTotpTmp
 *   R-->>U: encryptedSecret（進行中の設定が無ければ undefined: ConflictError）
 *   U->>T: verifyTotpCode
 *   T-->>U: 時間ステップ（コードが違えば undefined: ForbiddenError）
 *   U->>T: createRecoveryCodes
 *   T-->>U: 10 個のコード
 *   U->>R: createTotp
 *   R-->>U: 完了（すでに有効なら UniqueConstraintError: ConflictError）
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID
 * @param input.code - 認証アプリが新しい秘密に対して表示している 6 桁の数字
 * @returns `recoveryCodes`（10 個のコード。見せるのは 1 回だけ）。失敗すると ConflictError
 * （進行中の設定が無い、またはすでに有効）、ForbiddenError（コードが違う）、
 * DatabaseError のどれか
 */
export const updateTotp = Effect.fn('updateTotp')(function* (
  input: z.infer<typeof UpdateTotpInput>,
) {
  const now = yield* DateTime.nowAsDate
  const tmp = yield* UserTotpService.readTotpTmp({ userId: input.userId, now })
  if (tmp === undefined) {
    return yield* new ConflictError({
      message: '進行中の設定がありません。もう一度始めてください。',
    })
  }
  const counter = yield* TotpService.verifyTotpCode({
    userId: input.userId,
    encryptedSecret: tmp.encryptedSecret,
    code: input.code,
    now,
  })
  if (counter === undefined) {
    return yield* new ForbiddenError({ message: 'コードが違います。' })
  }
  const recoveryCodes = yield* TotpService.createRecoveryCodes()
  const created = yield* Effect.result(
    UserTotpService.createTotp({
      userId: input.userId,
      encryptedSecret: tmp.encryptedSecret,
      counter,
      recoveryCodes,
      now,
    }),
  )
  if (Result.isFailure(created)) {
    if (created.failure._tag === 'UniqueConstraintError') {
      return yield* new ConflictError({ message: '2 段階認証はすでに有効です。' })
    }
    return yield* created.failure
  }
  return { recoveryCodes } as const
})

const DeleteTotpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ログイン中のユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    code: z.string().brand<'SecondFactorCode'>().meta({
      description: '入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード',
      example: '492039',
    }),
  })
  .readonly()
  .meta({ description: '2 段階認証を無効にするための入力' })

/**
 * 2 段階認証を無効にする。ログインしているだけでは足りず、認証アプリのコードかリカバリーコードを
 * 求める。ほかの人の手に渡ったログインでは、2 段階目を外せない。間違ったコードは、ログインの
 * 2 段階目（`createSessionSecondFactor`）と合わせて数え、同じようにロックする。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteTotp
 *   participant T as UserTotpService（D1）
 *   participant F as TotpDomain
 *   participant C as TotpService
 *   U->>T: readSecondFactor
 *   T-->>U: encryptedSecret, lastCounter, failedAt（2 段階認証が無効なら undefined: ConflictError）
 *   U->>F: readSecondFactorLock
 *   F-->>U: open（locked なら TooManyRequestsError）
 *   U->>T: createTotpFailure
 *   T-->>U: 数えた（false なら TooManyRequestsError。同時に届いた試行が残りの枠を使い切った）
 *   U->>F: readSecondFactorCode
 *   alt リカバリーコード
 *     F-->>U: recovery
 *     U->>T: deleteRecoveryCode
 *     T-->>U: 行を削除したかどうか（false なら ForbiddenError）
 *   else 6 桁の数字
 *     F-->>U: totp
 *     U->>C: verifyTotpCode
 *     C-->>U: 時間ステップ（違う、または使用済みなら undefined: ForbiddenError）
 *     U->>T: createTotpUse
 *     T-->>U: 完了（同じコードが同時に使われたら UniqueConstraintError: ForbiddenError）
 *   end
 *   U->>T: deleteTotp
 *   T-->>U: 完了（秘密・リカバリーコード・数えた回数を削除）
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID
 * @param input.code - 入力されたもの。認証アプリの 6 桁の数字か、リカバリーコード
 * @returns なし。失敗すると ConflictError（有効ではない）、ForbiddenError（コードが違う）、
 * TooManyRequestsError（ロック中）、DatabaseError のどれか
 */
export const deleteTotp = Effect.fn('deleteTotp')(function* (
  input: z.infer<typeof DeleteTotpInput>,
) {
  const now = yield* DateTime.nowAsDate
  const factor = yield* UserTotpService.readSecondFactor({ userId: input.userId })
  if (factor === undefined) {
    return yield* new ConflictError({ message: '2 段階認証は有効ではありません。' })
  }
  const lock = TotpDomain.readSecondFactorLock({
    now,
    failedAt: factor.failedAt,
    maxFailures: SECOND_FACTOR_MAX_FAILURES,
    lockSeconds: SECOND_FACTOR_LOCK_SECONDS,
  })
  if (lock.type === 'locked') {
    return yield* new TooManyRequestsError({ retryAfter: lock.retryAfter })
  }
  // 試行を数えるのは、ログインの 2 段階目（createSessionSecondFactor）と同じ理由で、コードを
  // 見る前。
  const counted = yield* UserTotpService.createTotpFailure({
    userId: input.userId,
    now,
    since: new Date(now.getTime() - SECOND_FACTOR_LOCK_SECONDS * 1000),
    maxFailures: SECOND_FACTOR_MAX_FAILURES,
  })
  if (!counted) {
    // ロックを読んだ後で、同時に届いた試行が残りの枠を使い切った。そのロックは、遅くとも間違った
    // コードを数える時間が過ぎれば終わる。
    return yield* new TooManyRequestsError({ retryAfter: SECOND_FACTOR_LOCK_SECONDS })
  }
  const entered = TotpDomain.readSecondFactorCode({ code: input.code })
  if (entered.type === 'recovery') {
    const used = yield* UserTotpService.deleteRecoveryCode({
      userId: input.userId,
      code: entered.code,
    })
    if (!used) {
      return yield* new ForbiddenError({ message: 'コードが違います。' })
    }
  }
  if (entered.type === 'totp') {
    const counter = yield* TotpService.verifyTotpCode({
      userId: input.userId,
      encryptedSecret: factor.encryptedSecret,
      code: entered.code,
      now,
      afterCounter: factor.lastCounter,
    })
    if (counter === undefined) {
      return yield* new ForbiddenError({ message: 'コードが違います。' })
    }
    const stored = yield* Effect.result(
      UserTotpService.createTotpUse({ userId: input.userId, counter, now }),
    )
    if (Result.isFailure(stored)) {
      // 同じコードが同時に 2 回届き、もう一方のリクエストが使った。
      if (stored.failure._tag === 'UniqueConstraintError') {
        return yield* new ForbiddenError({ message: 'コードが違います。' })
      }
      return yield* stored.failure
    }
  }
  yield* UserTotpService.deleteTotp({ userId: input.userId })
  return undefined
})
