import { createLocalJWKSet, errors, importJWK, jwtVerify, SignJWT } from 'jose'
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

// 検証済みのアクセストークンが持つべきクレーム。
const AccessTokenClaimsSchema = z.object({ sub: z.cuid2() })

// 検証済みのリフレッシュトークンが持つべきクレーム: ユーザー、ログイン（系列）、トークン（行）。
const RefreshTokenClaimsSchema = z.object({ sub: z.cuid2(), sid: z.cuid2(), jti: z.cuid2() })

// 検証済みの 2 段階目のトークンが持つべきクレーム。
const SecondFactorTokenClaimsSchema = z.object({ sub: z.cuid2() })

/**
 * トークンに署名する Ed25519 の秘密鍵を取り込む。すべてのトークンのヘッダーにその `kid` が入り、
 * 検証側はそれで公開鍵を選ぶ。
 */
function importSigningKey() {
  return importJWK(
    {
      kty: env.JWT_PRIVATE_KEY.kty,
      crv: env.JWT_PRIVATE_KEY.crv,
      x: env.JWT_PRIVATE_KEY.x,
      d: env.JWT_PRIVATE_KEY.d,
    },
    env.JWT_PRIVATE_KEY.alg,
  )
}

type VerifyJwtInput = {
  /** 検証するトークン */
  readonly token: string
  /** トークンが持つべき `aud` */
  readonly audience: string
  /** トークンが持つべき `typ` */
  readonly type: string
}

/**
 * JWT の署名と登録済みクレームを検証し、ペイロードを返す。
 *
 * 通るのは、署名が `kid` の公開鍵と合い、アルゴリズム（EdDSA のみ。ヘッダーが求めるものには
 * 従わない）、`typ`、`iss`、`aud`、有効期限がすべて正しいときだけ。`alg: none`、共通鍵の
 * アルゴリズム、知らない `kid` は署名を見る前に弾き、クレームは署名が通ってから見る。
 *
 * @throws InvalidTokenError（`expired` または `invalid`）
 */
async function verifyJwt(input: VerifyJwtInput) {
  try {
    const { payload } = await jwtVerify(
      input.token,
      createLocalJWKSet({ keys: [...env.JWT_PUBLIC_KEYS.keys] }),
      {
        algorithms: ['EdDSA'],
        issuer: TOKEN_ISSUER,
        audience: input.audience,
        typ: input.type,
        requiredClaims: ['exp'],
      },
    )
    return payload
  } catch (cause) {
    // 失敗の種類だけを残す。投げられたエラーはトークンのクレームを含みうる。
    throw new InvalidTokenError({
      reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid',
    })
  }
}

type SignAccessTokenInput = {
  /** ログイン中のユーザーの ID */
  readonly userId: string
}

/**
 * アクセストークン（JWT）に署名する。DB にはアクセスしない。
 *
 * クレームは `iss`、`aud`（API）、`sub`（ユーザー ID）、`iat`（現在）、`exp`（5 分後）だけにする。
 * JWT のペイロードは、持っている人なら誰でも読めるため。`typ` は `at+jwt`。
 *
 * @returns 署名済みのアクセストークン
 */
export async function signAccessToken(input: SignAccessTokenInput) {
  return new SignJWT()
    .setProtectedHeader({
      alg: env.JWT_PRIVATE_KEY.alg,
      typ: ACCESS_TOKEN_TYPE,
      kid: env.JWT_PRIVATE_KEY.kid,
    })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(ACCESS_TOKEN_AUDIENCE)
    .setSubject(input.userId)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_MAX_AGE} seconds`)
    .sign(await importSigningKey())
}

type VerifyAccessTokenInput = {
  /** アクセストークンの Cookie の値 */
  readonly token: string
}

/**
 * アクセストークンを検証する。DB にはアクセスしない。
 *
 * リフレッシュトークンは通らない。`typ` と `aud` が違う。
 *
 * @returns `userId`（トークンの `sub`）
 * @throws InvalidTokenError（`expired` または `invalid`）
 */
export async function verifyAccessToken(input: VerifyAccessTokenInput) {
  const payload = await verifyJwt({
    token: input.token,
    audience: ACCESS_TOKEN_AUDIENCE,
    type: ACCESS_TOKEN_TYPE,
  })
  const claims = AccessTokenClaimsSchema.safeParse(payload)
  if (!claims.success) throw new InvalidTokenError({ reason: 'invalid' })
  return { userId: claims.data.sub }
}

type SignRefreshTokenInput = {
  /** ログイン中のユーザーの ID */
  readonly userId: string
  /** ログイン（リフレッシュトークンの系列）の ID */
  readonly familyId: string
  /** トークンの ID（データベースの行の ID） */
  readonly tokenId: string
  /** トークンの発行時刻（行の `createdAt`） */
  readonly issuedAt: Date
  /** トークンの有効期限（行の `expiresAt`） */
  readonly expiresAt: Date
}

/**
 * リフレッシュトークン（JWT）に署名する。DB にはアクセスしない。
 *
 * クレームはログイン（`sid`）とトークン（`jti`、行の ID）を指す。`typ`（`rt+jwt`）と `aud` は
 * アクセストークンと違うので、アクセストークンとしては使えない。`iat` と `exp` は時計ではなく行から
 * 取る。同じ行にもう一度署名するとまったく同じトークンになり、ローテーションの競合に負けた
 * リクエストにはそれを返す。
 *
 * @returns 署名済みのリフレッシュトークン
 */
export async function signRefreshToken(input: SignRefreshTokenInput) {
  return new SignJWT({ sid: input.familyId })
    .setProtectedHeader({
      alg: env.JWT_PRIVATE_KEY.alg,
      typ: REFRESH_TOKEN_TYPE,
      kid: env.JWT_PRIVATE_KEY.kid,
    })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(REFRESH_TOKEN_AUDIENCE)
    .setSubject(input.userId)
    .setJti(input.tokenId)
    .setIssuedAt(input.issuedAt)
    .setExpirationTime(input.expiresAt)
    .sign(await importSigningKey())
}

type VerifyRefreshTokenInput = {
  /** リフレッシュトークンの Cookie の値 */
  readonly token: string
}

/**
 * リフレッシュトークンを検証する。DB にはアクセスしない。そのトークンがログインの現在のトークンか
 * どうかは、呼び出し側が調べる。
 *
 * アクセストークンは通らない。`typ` と `aud` が違う。
 *
 * @returns `userId`（`sub`）、`familyId`（`sid`）、`tokenId`（`jti`）
 * @throws InvalidTokenError（`expired` または `invalid`）
 */
export async function verifyRefreshToken(input: VerifyRefreshTokenInput) {
  const payload = await verifyJwt({
    token: input.token,
    audience: REFRESH_TOKEN_AUDIENCE,
    type: REFRESH_TOKEN_TYPE,
  })
  const claims = RefreshTokenClaimsSchema.safeParse(payload)
  if (!claims.success) throw new InvalidTokenError({ reason: 'invalid' })
  return { userId: claims.data.sub, familyId: claims.data.sid, tokenId: claims.data.jti }
}

type SignSecondFactorTokenInput = {
  /** ログインの 1 段階目を通ったユーザーの ID */
  readonly userId: string
}

/**
 * 2 段階目のトークン（JWT）に署名する。ログインの 1 段階目（パスワード・GitHub・Google）を通り、
 * 認証アプリのコードを待っていることの証明になる。DB にはアクセスしない。
 *
 * 有効期限は 10 分で、これだけではログインにならない。`typ`（`2fa+jwt`）と `aud` がアクセス
 * トークンともリフレッシュトークンとも違うので、2 段階目でしか通らない。
 *
 * @returns 署名済みの 2 段階目のトークン
 */
export async function signSecondFactorToken(input: SignSecondFactorTokenInput) {
  return new SignJWT()
    .setProtectedHeader({
      alg: env.JWT_PRIVATE_KEY.alg,
      typ: SECOND_FACTOR_TOKEN_TYPE,
      kid: env.JWT_PRIVATE_KEY.kid,
    })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(SECOND_FACTOR_TOKEN_AUDIENCE)
    .setSubject(input.userId)
    .setIssuedAt()
    .setExpirationTime(`${SECOND_FACTOR_TOKEN_MAX_AGE} seconds`)
    .sign(await importSigningKey())
}

type VerifySecondFactorTokenInput = {
  /** 2 段階目のトークンの Cookie の値 */
  readonly token: string
}

/**
 * 2 段階目のトークンを検証する。DB にはアクセスしない。
 *
 * アクセストークンもリフレッシュトークンも通らない。`typ` と `aud` が違う。
 *
 * @returns `userId`（トークンの `sub`）。1 段階目を通ったユーザー
 * @throws InvalidTokenError（`expired` または `invalid`）
 */
export async function verifySecondFactorToken(input: VerifySecondFactorTokenInput) {
  const payload = await verifyJwt({
    token: input.token,
    audience: SECOND_FACTOR_TOKEN_AUDIENCE,
    type: SECOND_FACTOR_TOKEN_TYPE,
  })
  const claims = SecondFactorTokenClaimsSchema.safeParse(payload)
  if (!claims.success) throw new InvalidTokenError({ reason: 'invalid' })
  return { userId: claims.data.sub }
}

/**
 * トークンを検証する公開鍵（JWK Set）を返す。DB にはアクセスしない。
 *
 * セットには複数の鍵を入れられる。署名鍵を入れ替える間、古い公開鍵は、それで署名したトークンの
 * 期限が切れるまで残す。
 *
 * @returns JWK Set（`{ keys }`）
 */
export function readJwks() {
  return env.JWT_PUBLIC_KEYS
}
