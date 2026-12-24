/**
 * サーバーの鍵を作り、.env に書く行を出力する。トークン（JWT）に署名する Ed25519 の鍵と、認証アプリ
 * （TOTP）の秘密を保存前に暗号化する AES-256 の鍵。鍵を作るのは jose で、使うときも同じライブラリを
 * 使う。使い方: pnpm keygen >> .env
 */
import { calculateJwkThumbprint, exportJWK, generateKeyPair, generateSecret } from 'jose'

const pair = await generateKeyPair('EdDSA', { extractable: true })
const privateKey = await exportJWK(pair.privateKey)
const publicKey = await exportJWK(pair.publicKey)
// 秘密鍵と公開鍵の違いは `d` があるかどうかだけ。公開鍵は GET /api/.well-known/jwks.json が返す。
// 鍵 ID は公開鍵のサムプリント（RFC 7638）なので、同じ鍵にはいつも同じ ID が付き、別の鍵と重なる
// ことはない。
const key = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: publicKey.x ?? '',
  kid: await calculateJwkThumbprint(publicKey),
  alg: 'EdDSA',
}
// 256 ビットの乱数の base64url。
const totpKey = await exportJWK(await generateSecret('A256GCM', { extractable: true }))

process.stdout.write(
  `JWT_PRIVATE_KEY=${JSON.stringify({ ...key, d: privateKey.d ?? '' })}\nJWT_PUBLIC_KEYS=${JSON.stringify(
    { keys: [{ ...key, use: 'sig' }] },
  )}\nTOTP_ENCRYPTION_KEY=${totpKey.k ?? ''}\n`,
)
