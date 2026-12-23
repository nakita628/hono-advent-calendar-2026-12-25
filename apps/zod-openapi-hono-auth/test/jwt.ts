/**
 * テスト実行時の鍵で、任意の JWT に署名する。サーバーが発行しないトークン（違う audience、
 * 欠けたクレーム、別の `typ`）をテストで作るために使う。
 */
import { decodeJwt, decodeProtectedHeader, importJWK, SignJWT } from 'jose'

import { env } from '@/data'

type SignTestJwtInput = {
  /** ヘッダーの `typ` */
  readonly typ: string
  /** ペイロード */
  readonly claims: Readonly<Record<string, string | number>>
}

export async function signTestJwt(input: SignTestJwtInput) {
  const { kty, crv, x, d, kid } = env.JWT_PRIVATE_KEY
  return new SignJWT(input.claims)
    .setProtectedHeader({ alg: 'EdDSA', typ: input.typ, kid })
    .sign(await importJWK({ kty, crv, x, d }, 'EdDSA'))
}

/** JWT のペイロードを、検証せずに読む。 */
export function readJwtPayload(token: string) {
  return decodeJwt(token)
}

/** JWT のヘッダーを、検証せずに読む。 */
export function readJwtHeader(token: string) {
  return decodeProtectedHeader(token)
}
