import type { RouteHandler } from '@hono/zod-openapi'

import type { Env } from '@/api/lib'
import type { getWellKnownJwksJsonRoute } from '@/api/routes'
import { JwksSchema } from '@/api/routes'
import * as JwksUseCase from '@/api/usecases'

/**
 * GET /api/.well-known/jwks.json: トークンを検証する公開鍵を返す。
 *
 * 返すのは公開鍵だけ。レスポンスのスキーマに秘密の部分（`d`）は無く、`JwksSchema.parse` が
 * スキーマに無いフィールドをすべて落とす。
 */
export const getWellKnownJwksJsonRouteHandler: RouteHandler<
  typeof getWellKnownJwksJsonRoute,
  Env
> = (c) => {
  return c.json(JwksSchema.parse(JwksUseCase.readJwks()), 200)
}
