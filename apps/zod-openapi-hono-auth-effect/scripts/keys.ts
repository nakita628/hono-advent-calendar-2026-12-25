/**
 * サーバーの鍵を作る（`pnpm keygen` と、E2E のサーバーが使う）。トークン（JWT）に署名する
 * Ed25519 の鍵と、認証アプリの秘密（TOTP）を保存する前に暗号化する AES-256 の鍵。
 *
 * 鍵を作るのは jose。鍵を使うのも同じライブラリ。
 */
import {
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair as generateJoseKeyPair,
  generateSecret,
} from 'jose'

/** 署名に使う鍵の組を 1 つ作り、秘密鍵（JWK）と公開鍵（JWK）を返す。 */
export async function generateKeyPair() {
  const pair = await generateJoseKeyPair('EdDSA', { extractable: true })
  const privateKey = await exportJWK(pair.privateKey)
  const publicKey = await exportJWK(pair.publicKey)
  // 鍵 ID は公開鍵の拇印（RFC 7638）。同じ鍵はいつも同じ ID になり、違う鍵が同じ ID になることは
  // ない。
  const kid = await calculateJwkThumbprint(publicKey)
  const base = { kty: 'OKP', crv: 'Ed25519', x: publicKey.x ?? '', kid, alg: 'EdDSA' } as const
  return {
    privateJwk: { ...base, d: privateKey.d ?? '' },
    publicJwk: { ...base, use: 'sig' } as const,
  }
}

/** TOTP の秘密を暗号化する鍵を作る。256 ビットの乱数を base64url で表したもの。 */
export async function generateTotpEncryptionKey() {
  const secret = await generateSecret('A256GCM', { extractable: true })
  const jwk = await exportJWK(secret)
  return jwk.k ?? ''
}

/** 環境変数 JWT_PRIVATE_KEY・JWT_PUBLIC_KEYS（JSON 文字列）・TOTP_ENCRYPTION_KEY の値を作る。 */
export async function generateEnv() {
  const { privateJwk, publicJwk } = await generateKeyPair()
  return {
    JWT_PRIVATE_KEY: JSON.stringify(privateJwk),
    JWT_PUBLIC_KEYS: JSON.stringify({ keys: [publicJwk] }),
    TOTP_ENCRYPTION_KEY: await generateTotpEncryptionKey(),
  }
}
