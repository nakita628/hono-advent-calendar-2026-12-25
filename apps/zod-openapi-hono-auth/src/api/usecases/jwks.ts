import * as JwtService from '@/api/services'

/**
 * アクセストークンとリフレッシュトークンを検証する公開鍵（JWK Set）を返す。
 *
 * @returns JWK Set（`{ keys }`）
 */
export function readJwks() {
  return JwtService.readJwks()
}
