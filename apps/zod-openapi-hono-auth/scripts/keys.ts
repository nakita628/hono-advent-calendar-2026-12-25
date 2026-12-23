/**
 * サーバーの鍵を作る（`pnpm keygen` とテストが使う）。トークン（JWT）に署名する Ed25519 の鍵と、
 * 認証アプリの秘密（TOTP）を保存する前に暗号化する AES-256 の鍵。
 */
import { exportJWK, generateSecret } from 'jose'

/** 鍵ペアを 1 つ作り、秘密鍵（JWK）と公開鍵（JWK）を返す。 */
export async function generateKeyPair() {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
  if (!('privateKey' in pair)) throw new Error('Ed25519 の鍵を作れませんでした')
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const kid = crypto.randomUUID()
  const base = { kty: 'OKP', crv: 'Ed25519', x: jwk.x ?? '', kid, alg: 'EdDSA' } as const
  return { privateJwk: { ...base, d: jwk.d ?? '' }, publicJwk: { ...base, use: 'sig' } as const }
}

/**
 * TOTP の秘密を暗号化する鍵を作る。256 ビットの乱数を base64url で表したもの。この鍵を使う
 * jose に作らせる。
 */
export async function generateTotpEncryptionKey() {
  const secret = await generateSecret('A256GCM', { extractable: true })
  const jwk = await exportJWK(secret)
  return jwk.k ?? ''
}

/**
 * 環境変数 JWT_PRIVATE_KEY と JWT_PUBLIC_KEYS の値（JSON 文字列）と、TOTP_ENCRYPTION_KEY の値を
 * 作る。
 */
export async function generateEnv() {
  const { privateJwk, publicJwk } = await generateKeyPair()
  return {
    JWT_PRIVATE_KEY: JSON.stringify(privateJwk),
    JWT_PUBLIC_KEYS: JSON.stringify({ keys: [publicJwk] }),
    TOTP_ENCRYPTION_KEY: await generateTotpEncryptionKey(),
  }
}
