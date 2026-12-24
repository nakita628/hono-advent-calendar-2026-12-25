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

// 検証済みのアクセストークンが持つべきクレーム: ユーザーと、ログイン中の端末。
const AccessTokenClaimsSchema = z.object({ sub: z.cuid2(), sid: z.cuid2() })

// 検証済みのリフレッシュトークンが持つべきクレーム: ユーザー、ログイン（系列）、トークン（行）。
const RefreshTokenClaimsSchema = z.object({ sub: z.cuid2(), sid: z.cuid2(), jti: z.cuid2() })

// 検証済みの 2 段階目のトークンが持つべきクレーム。
const SecondFactorTokenClaimsSchema = z.object({ sub: z.cuid2() })

// トークンを検証する公開鍵。ヘッダーの `kid` で選ばれる。アルゴリズムは検証側が EdDSA に決めていて、
// ヘッダーが求めるものには従わない。`alg: none`、共通鍵のアルゴリズム、知らない `kid` は、署名を
// 見る前に弾く。クレームは署名が通ってから見る。
const publicKeys = createLocalJWKSet({ keys: [...env.JWT_PUBLIC_KEYS.keys] })

type SignAccessTokenInput = {
  /** ログイン中のユーザーの ID */
  readonly userId: string
  /** ログイン中の端末の ID（リフレッシュトークンの系列の ID） */
  readonly deviceId: string
}

/**
 * アクセストークン（JWT）に署名する。DB にはアクセスしない。
 *
 * クレームは `iss`、`aud`（API）、`sub`（ユーザー ID）、`sid`（端末の ID）、`iat`（現在）、`exp`
 * （5 分後）だけにする。JWT のペイロードは、持っている人なら誰でも読めるため。`typ` は `at+jwt`。
 *
 * @returns 署名済みのアクセストークン
 */
export function signAccessToken(input: SignAccessTokenInput) {
  return new SignJWT({ sid: input.deviceId })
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
    .sign(env.JWT_PRIVATE_KEY)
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
 * @returns `userId`（トークンの `sub`）と `deviceId`（`sid`）
 * @throws InvalidTokenError（`expired` または `invalid`）
 */
export async function verifyAccessToken(input: VerifyAccessTokenInput) {
  try {
    const { payload } = await jwtVerify(input.token, publicKeys, {
      algorithms: ['EdDSA'],
      typ: ACCESS_TOKEN_TYPE,
      issuer: TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
      requiredClaims: ['exp'],
    })
    const claims = AccessTokenClaimsSchema.parse(payload)
    return { userId: claims.sub, deviceId: claims.sid }
  } catch (cause) {
    // 失敗の種類だけを残す。投げられたエラーはトークンのクレームを含みうる。
    throw new InvalidTokenError({
      reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid',
    })
  }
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
export function signRefreshToken(input: SignRefreshTokenInput) {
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
    .sign(env.JWT_PRIVATE_KEY)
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
  try {
    const { payload } = await jwtVerify(input.token, publicKeys, {
      algorithms: ['EdDSA'],
      typ: REFRESH_TOKEN_TYPE,
      issuer: TOKEN_ISSUER,
      audience: REFRESH_TOKEN_AUDIENCE,
      requiredClaims: ['exp'],
    })
    const claims = RefreshTokenClaimsSchema.parse(payload)
    return { userId: claims.sub, familyId: claims.sid, tokenId: claims.jti }
  } catch (cause) {
    // 失敗の種類だけを残す。投げられたエラーはトークンのクレームを含みうる。
    throw new InvalidTokenError({
      reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid',
    })
  }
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
export function signSecondFactorToken(input: SignSecondFactorTokenInput) {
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
    .sign(env.JWT_PRIVATE_KEY)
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
  try {
    const { payload } = await jwtVerify(input.token, publicKeys, {
      algorithms: ['EdDSA'],
      typ: SECOND_FACTOR_TOKEN_TYPE,
      issuer: TOKEN_ISSUER,
      audience: SECOND_FACTOR_TOKEN_AUDIENCE,
      requiredClaims: ['exp'],
    })
    const claims = SecondFactorTokenClaimsSchema.parse(payload)
    return { userId: claims.sub }
  } catch (cause) {
    // 失敗の種類だけを残す。投げられたエラーはトークンのクレームを含みうる。
    throw new InvalidTokenError({
      reason: cause instanceof errors.JWTExpired ? 'expired' : 'invalid',
    })
  }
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
