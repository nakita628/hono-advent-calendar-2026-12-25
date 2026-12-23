import type { RouteHandler } from '@hono/zod-openapi'
import { Effect } from 'effect'

import type { Env } from '@/api/lib'
import type { getWellKnownJwksJsonRoute } from '@/api/routes'
import { JwksSchema } from '@/api/routes'
import * as JwksUseCase from '@/api/usecases'

/**
 * GET /api/.well-known/jwks.json: トークンを検証する公開鍵を返す。
 *
 * 返すのは公開鍵だけ。応答のスキーマに秘密の項目（`d`）は無く、`JwksSchema.parse` はスキーマに無い
 * 項目をすべて落とす。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as クライアント
 *   participant H as getWellKnownJwksJsonRouteHandler
 *   participant U as JwksUseCase
 *   C->>H: GET /api/.well-known/jwks.json
 *   H->>U: readJwks
 *   U-->>H: JWK Set
 *   H-->>C: 200 { keys }
 * ```
 */
export const getWellKnownJwksJsonRouteHandler: RouteHandler<
  typeof getWellKnownJwksJsonRoute,
  Env
> = async (c) => {
  // 鍵を読むところは失敗しない。Effect を実行し、あとは普通のコードで書く。
  const jwks = await Effect.runPromise(JwksUseCase.readJwks())
  return c.json(JwksSchema.parse(jwks), 200)
}
