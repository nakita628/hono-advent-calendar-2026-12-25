import type { RouteHandler } from '@hono/zod-openapi'

import { UnauthorizedError } from '@/api/errors'
import type { Env } from '@/api/lib'
import { deleteSessionCookies } from '@/api/lib'
import type { putPasswordRoute } from '@/api/routes'
import * as PasswordResetUseCase from '@/api/usecases'

/**
 * PUT /api/password: メールのリンクのトークンで、新しいパスワードを設定する。
 *
 * 終わっても誰もログインしていない。そのユーザーのログインはすべて終わっているので、この
 * ブラウザのログインの Cookie も削除する。次のログインでは新しいパスワードを使う。
 *
 * - 変更できた: 204 + Set-Cookie（両方の Cookie を削除）
 * - UnauthorizedError（リンクを知らない、使用済み、期限切れ）: 401 problem
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const putPasswordRouteHandler: RouteHandler<typeof putPasswordRoute, Env> = async (c) => {
  const data = c.req.valid('json')
  try {
    await PasswordResetUseCase.updatePassword({
      token: data.token,
      password: data.password,
      origin: new URL(c.req.url).origin,
    })
    deleteSessionCookies(c)
    return c.body(null, 204)
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return c.json(
        {
          type: '/problems/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: error.message,
          instance: c.req.path,
        } as const,
        401,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    throw error
  }
}
