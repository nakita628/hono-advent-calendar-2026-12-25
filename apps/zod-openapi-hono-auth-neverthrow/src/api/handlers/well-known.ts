import type { RouteHandler } from '@hono/zod-openapi'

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
 * 鍵を読むことは失敗しない（Worker の起動時に確かめてある）ので、分ける `Result` が無い。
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
> = (c) => c.json(JwksSchema.parse(JwksUseCase.readJwks()), 200)
