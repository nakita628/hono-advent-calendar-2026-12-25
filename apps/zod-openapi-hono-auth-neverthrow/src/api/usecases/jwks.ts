import * as JwtService from '@/api/services'

/**
 * アクセストークンとリフレッシュトークンを検証する公開鍵（JWK Set）を返す。
 *
 * ここで失敗するものは無い（鍵は Worker の起動時に検証してある）ので、値を `Result` に包まず、
 * そのまま返す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as readJwks
 *   participant J as JwtService
 *   U->>J: readJwks
 *   J-->>U: JWK Set（公開鍵だけ）
 * ```
 *
 * @returns JWK Set（`{ keys }`）
 */
export const readJwks = () => JwtService.readJwks()
