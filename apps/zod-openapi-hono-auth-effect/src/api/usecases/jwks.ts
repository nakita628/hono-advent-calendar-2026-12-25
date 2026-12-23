import { Effect } from 'effect'

import * as JwtService from '@/api/services'

/**
 * アクセストークンとリフレッシュトークンを検証する公開鍵（JWK Set）を返す。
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
export const readJwks = Effect.fn('readJwks')(() => JwtService.readJwks())
