import { DateTime, Effect } from 'effect'
import { createLocalJWKSet, errors, jwtVerify, SignJWT } from 'jose'
import * as z from 'zod'

import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_MAX_AGE,
  ACCESS_TOKEN_TYPE,
  REFRESH_TOKEN_AUDIENCE,
  REFRESH_TOKEN_TYPE,
  SECOND_FACTOR_TOKEN_AUDIENCE,
  SECOND_FACTOR_TOKEN_MAX_AGE,
  SECOND_FACTOR_TOKEN_TYPE,
  TOKEN_ISSUER,
} from '@/api/constants'
import { InvalidTokenError } from '@/api/errors'
import { env } from '@/data'

// 署名も検証も jose が行う（`SignJWT`・`jwtVerify`）。鍵は環境変数の JWK をそのまま渡す。jose が
// 1 度だけ取り込み、使い回す。Ed25519 の署名は決定的で、同じヘッダーとクレームからはいつも同じ
// トークンができる。

// トークンの検証に使う公開鍵。jose がヘッダーの `kid` で鍵を選ぶ。
const publicKeys = createLocalJWKSet({ keys: [...env.JWT_PUBLIC_KEYS.keys] })

const SignAccessTokenInput = z
  .object({
    userId: z
      .string()
      .meta({ description: 'ログイン中のユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    deviceId: z.string().meta({
      description: 'ログイン中の端末の ID（リフレッシュトークンの系列の ID）',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'アクセストークンに署名するための入力' })

/**
 * アクセストークン（JWT）に署名する。DB にはアクセスしない。
 *
 * 何のトークンかはヘッダーが表す（`typ: at+jwt`）。クレームは `iss`、`aud`（API）、`sub`
 * （ユーザー ID）、`sid`（端末の ID）、`iat`（現在）、`exp`（5 分後）だけにする。JWT のペイロードは、
 * 持っている人なら誰でも読めるため。
 *
 * ```mermaid
 * flowchart LR
 *   U["userId, deviceId"] --> C["ヘッダー: alg=EdDSA, typ=at+jwt, kid<br/>クレーム: iss, aud=api, sub, sid, iat=現在, exp=5 分後"]
 *   C --> S["SignJWT（jose）"] --> T[アクセストークン]
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID
 * @param input.deviceId - ログイン中の端末の ID（リフレッシュトークンの系列の ID）
 * @returns 署名済みのアクセストークン
 */
export const signAccessToken = Effect.fn('signAccessToken')(function* (
  input: z.infer<typeof SignAccessTokenInput>,
) {
  const now = yield* DateTime.nowAsDate
  return yield* Effect.promise(() =>
    new SignJWT({ sid: input.deviceId })
      .setProtectedHeader({ alg: 'EdDSA', typ: ACCESS_TOKEN_TYPE, kid: env.JWT_PRIVATE_KEY.kid })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(ACCESS_TOKEN_AUDIENCE)
      .setSubject(input.userId)
      .setIssuedAt(now)
      .setExpirationTime(new Date(now.getTime() + ACCESS_TOKEN_MAX_AGE * 1000))
      .sign(env.JWT_PRIVATE_KEY),
  )
})

const VerifyAccessTokenInput = z
  .object({
    token: z.string().meta({
      description: 'アクセストークンの Cookie の値',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6ImF0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: 'アクセストークンを検証するための入力' })

const AccessTokenClaimsSchema = z
  .object({
    sub: z
      .cuid2()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    sid: z
      .cuid2()
      .brand<'DeviceId'>()
      .meta({ description: 'ログイン中の端末の ID', example: 'rf9a2b3c4d5e6f7g8h9i0j1k' }),
  })
  .readonly()
  .meta({ description: '検証を通ったアクセストークンが必ず持つクレーム' })

/**
 * アクセストークンを検証する。DB にはアクセスしない。
 *
 * 通るのは、署名が `kid` の公開鍵と合い、アルゴリズム（EdDSA のみ。ヘッダーが求めるものには
 * 従わない）、`typ`、`iss`、`aud`、有効期限がすべて正しいときだけ。`alg: none`、共通鍵の
 * アルゴリズム、知らない `kid` は署名を見る前に弾く。リフレッシュトークンは通らない。`typ` と
 * `aud` が違う。
 *
 * ```mermaid
 * flowchart LR
 *   T[トークン] --> A{alg が EdDSA で、<br/>kid の公開鍵があるか}
 *   A -- いいえ --> I[InvalidTokenError（invalid）]
 *   A -- はい --> V{署名, typ, iss, aud}
 *   V -- 違う --> I
 *   V -- 正しい --> E{exp}
 *   E -- 過ぎた --> X[InvalidTokenError（expired）]
 *   E -- まだ --> S["userId（sub）, deviceId（sid）"]
 * ```
 *
 * @param input.token - アクセストークンの Cookie の値
 * @returns `userId`（`UserId` のブランド付き）と `deviceId`（`DeviceId` のブランド付き）。失敗すると
 * InvalidTokenError（`expired` または `invalid`）
 */
export const verifyAccessToken = Effect.fn('verifyAccessToken')(function* (
  input: z.infer<typeof VerifyAccessTokenInput>,
) {
  const now = yield* DateTime.nowAsDate
  const verified = yield* Effect.tryPromise({
    try: () =>
      jwtVerify(input.token, publicKeys, {
        algorithms: ['EdDSA'],
        typ: ACCESS_TOKEN_TYPE,
        issuer: TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
        requiredClaims: ['sub', 'iat', 'exp'],
        currentDate: now,
      }),
    // 失敗の種類だけを残す。トークン自体をログに出してはいけない。
    catch: (cause) =>
      new InvalidTokenError({ reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid' }),
  })
  const claims = AccessTokenClaimsSchema.safeParse(verified.payload)
  if (!claims.success) return yield* new InvalidTokenError({ reason: 'invalid' })
  return { userId: claims.data.sub, deviceId: claims.data.sid } as const
})

const SignRefreshTokenInput = z
  .object({
    userId: z
      .string()
      .meta({ description: 'ログイン中のユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    familyId: z.string().meta({
      description: 'ログイン（リフレッシュトークンの系列）の ID',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
    tokenId: z.string().meta({
      description: 'トークンの ID（データベースの行の ID）',
      example: 'jt9a2b3c4d5e6f7g8h9i0j1k',
    }),
    issuedAt: z.date().meta({ description: 'トークンの発行時刻（行の `createdAt`）' }),
    expiresAt: z.date().meta({ description: 'トークンの有効期限（行の `expiresAt`）' }),
  })
  .readonly()
  .meta({ description: 'リフレッシュトークンに署名するための入力' })

/**
 * リフレッシュトークン（JWT）に署名する。DB にはアクセスしない。
 *
 * クレームはログイン（`sid`）とトークン（`jti`、行の ID）を指す。`typ` と `aud` は
 * アクセストークンと違うので、アクセストークンとしては使えない。`iat` と `exp` は時計ではなく行から
 * 取る。同じ行にもう一度署名するとまったく同じトークンになり、ローテーションの競合に負けた
 * リクエストにはそれを返す。
 *
 * ```mermaid
 * flowchart LR
 *   I["userId, familyId, tokenId<br/>issuedAt, expiresAt"] --> C["ヘッダー: alg=EdDSA, typ=rt+jwt, kid<br/>クレーム: iss, aud=refresh, sub, sid, jti, iat, exp"]
 *   C --> S["SignJWT（jose）"] --> T[リフレッシュトークン]
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID
 * @param input.familyId - ログイン（リフレッシュトークンの系列）の ID
 * @param input.tokenId - トークンの ID（データベースの行の ID）
 * @param input.issuedAt - トークンの発行時刻（行の `createdAt`）
 * @param input.expiresAt - トークンの有効期限（行の `expiresAt`）
 * @returns 署名済みのリフレッシュトークン
 */
export const signRefreshToken = Effect.fn('signRefreshToken')(function* (
  input: z.infer<typeof SignRefreshTokenInput>,
) {
  return yield* Effect.promise(() =>
    new SignJWT({ sid: input.familyId })
      .setProtectedHeader({ alg: 'EdDSA', typ: REFRESH_TOKEN_TYPE, kid: env.JWT_PRIVATE_KEY.kid })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(REFRESH_TOKEN_AUDIENCE)
      .setSubject(input.userId)
      .setJti(input.tokenId)
      .setIssuedAt(input.issuedAt)
      .setExpirationTime(input.expiresAt)
      .sign(env.JWT_PRIVATE_KEY),
  )
})

const VerifyRefreshTokenInput = z
  .object({
    token: z.string().meta({
      description: 'リフレッシュトークンの Cookie の値',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6InJ0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: 'リフレッシュトークンを検証するための入力' })

const RefreshTokenClaimsSchema = z
  .object({
    sub: z
      .cuid2()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    sid: z.cuid2().brand<'DeviceId'>().meta({
      description: 'ログイン（リフレッシュトークンの系列）の ID',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
    jti: z.cuid2().brand<'RefreshTokenId'>().meta({
      description: 'トークンの ID（データベースの行の ID）',
      example: 'jt9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: '検証を通ったリフレッシュトークンが必ず持つクレーム' })

/**
 * リフレッシュトークンを検証する。DB にはアクセスしない。そのトークンがログインの現在のトークンか
 * どうかは、呼び出し側が調べる。
 *
 * 確かめる内容はアクセストークンと同じで、`typ` と `aud` はリフレッシュトークンのもの。
 * アクセストークンは通らない。
 *
 * ```mermaid
 * flowchart LR
 *   T[トークン] --> A{alg が EdDSA で、<br/>kid の公開鍵があるか}
 *   A -- いいえ --> I[InvalidTokenError（invalid）]
 *   A -- はい --> V{署名, typ, iss, aud}
 *   V -- 違う --> I
 *   V -- 正しい --> E{exp}
 *   E -- 過ぎた --> X[InvalidTokenError（expired）]
 *   E -- まだ --> S["userId（sub）, familyId（sid）, tokenId（jti）"]
 * ```
 *
 * @param input.token - リフレッシュトークンの Cookie の値
 * @returns `userId`・`familyId`・`tokenId`（それぞれのブランド付き）。失敗すると InvalidTokenError
 * （`expired` または `invalid`）
 */
export const verifyRefreshToken = Effect.fn('verifyRefreshToken')(function* (
  input: z.infer<typeof VerifyRefreshTokenInput>,
) {
  const now = yield* DateTime.nowAsDate
  const verified = yield* Effect.tryPromise({
    try: () =>
      jwtVerify(input.token, publicKeys, {
        algorithms: ['EdDSA'],
        typ: REFRESH_TOKEN_TYPE,
        issuer: TOKEN_ISSUER,
        audience: REFRESH_TOKEN_AUDIENCE,
        requiredClaims: ['sub', 'sid', 'jti', 'iat', 'exp'],
        currentDate: now,
      }),
    // 失敗の種類だけを残す。トークン自体をログに出してはいけない。
    catch: (cause) =>
      new InvalidTokenError({ reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid' }),
  })
  const claims = RefreshTokenClaimsSchema.safeParse(verified.payload)
  if (!claims.success) return yield* new InvalidTokenError({ reason: 'invalid' })
  return {
    userId: claims.data.sub,
    familyId: claims.data.sid,
    tokenId: claims.data.jti,
  } as const
})

const SignSecondFactorTokenInput = z
  .object({
    userId: z.string().meta({
      description: 'ログインの 1 段階目を通ったユーザーの ID',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
  })
  .readonly()
  .meta({ description: '2 段階目のトークンに署名するための入力' })

/**
 * 2 段階目のトークン（JWT）に署名する。ログインの 1 段階目（パスワード・GitHub・Google）を通り、
 * 認証アプリのコードを待っていることの証明になる。DB にはアクセスしない。
 *
 * 有効期限は 10 分で、これだけでは誰もログインできない。`typ` と `aud` がアクセストークンとも
 * リフレッシュトークンとも違うので、2 段階目でしか通らない。
 *
 * ```mermaid
 * flowchart LR
 *   U[userId] --> C["ヘッダー: alg=EdDSA, typ=2fa+jwt, kid<br/>クレーム: iss, aud=second-factor, sub, iat=現在, exp=10 分後"]
 *   C --> S["SignJWT（jose）"] --> T[2 段階目のトークン]
 * ```
 *
 * @param input.userId - ログインの 1 段階目を通ったユーザーの ID
 * @returns 署名済みの 2 段階目のトークン
 */
export const signSecondFactorToken = Effect.fn('signSecondFactorToken')(function* (
  input: z.infer<typeof SignSecondFactorTokenInput>,
) {
  const now = yield* DateTime.nowAsDate
  return yield* Effect.promise(() =>
    new SignJWT()
      .setProtectedHeader({
        alg: 'EdDSA',
        typ: SECOND_FACTOR_TOKEN_TYPE,
        kid: env.JWT_PRIVATE_KEY.kid,
      })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(SECOND_FACTOR_TOKEN_AUDIENCE)
      .setSubject(input.userId)
      .setIssuedAt(now)
      .setExpirationTime(new Date(now.getTime() + SECOND_FACTOR_TOKEN_MAX_AGE * 1000))
      .sign(env.JWT_PRIVATE_KEY),
  )
})

const VerifySecondFactorTokenInput = z
  .object({
    token: z.string().meta({
      description: '2 段階目のトークンの Cookie の値',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6IjJmYStqd3QiLCJraWQiOiIxIn0.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: '2 段階目のトークンを検証するための入力' })

const SecondFactorTokenClaimsSchema = z
  .object({
    sub: z
      .cuid2()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
  })
  .readonly()
  .meta({ description: '検証を通った 2 段階目のトークンが必ず持つクレーム' })

/**
 * 2 段階目のトークンを検証する。DB にはアクセスしない。
 *
 * 確かめる内容はアクセストークンと同じで、`typ` と `aud` は 2 段階目のトークンのもの。
 * アクセストークンもリフレッシュトークンも通らない。
 *
 * ```mermaid
 * flowchart LR
 *   T[トークン] --> A{alg が EdDSA で、<br/>kid の公開鍵があるか}
 *   A -- いいえ --> I[InvalidTokenError（invalid）]
 *   A -- はい --> V{署名, typ, iss, aud}
 *   V -- 違う --> I
 *   V -- 正しい --> E{exp}
 *   E -- 過ぎた --> X[InvalidTokenError（expired）]
 *   E -- まだ --> S["userId（sub）"]
 * ```
 *
 * @param input.token - 2 段階目のトークンの Cookie の値
 * @returns `userId`（`UserId` のブランド付き）。1 段階目を通ったユーザー。失敗すると
 * InvalidTokenError（`expired` または `invalid`）
 */
export const verifySecondFactorToken = Effect.fn('verifySecondFactorToken')(function* (
  input: z.infer<typeof VerifySecondFactorTokenInput>,
) {
  const now = yield* DateTime.nowAsDate
  const verified = yield* Effect.tryPromise({
    try: () =>
      jwtVerify(input.token, publicKeys, {
        algorithms: ['EdDSA'],
        typ: SECOND_FACTOR_TOKEN_TYPE,
        issuer: TOKEN_ISSUER,
        audience: SECOND_FACTOR_TOKEN_AUDIENCE,
        requiredClaims: ['sub', 'iat', 'exp'],
        currentDate: now,
      }),
    // 失敗の種類だけを残す。トークン自体をログに出してはいけない。
    catch: (cause) =>
      new InvalidTokenError({ reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid' }),
  })
  const claims = SecondFactorTokenClaimsSchema.safeParse(verified.payload)
  if (!claims.success) return yield* new InvalidTokenError({ reason: 'invalid' })
  return { userId: claims.data.sub } as const
})

/**
 * トークンを検証する公開鍵（JWK Set）を返す。DB にはアクセスしない。
 *
 * セットには複数の鍵を入れられる。署名鍵を入れ替える間、古い公開鍵は、それで署名したトークンの
 * 期限が切れるまで残す。
 *
 * ```mermaid
 * flowchart LR
 *   E["JWT_PUBLIC_KEYS<br/>（Worker の起動時に検証済み）"] --> K[JWK Set]
 * ```
 *
 * @returns JWK Set（`{ keys }`）
 */
export const readJwks = Effect.fn('readJwks')(() => Effect.succeed(env.JWT_PUBLIC_KEYS))
