import type { RouteHandler } from '@hono/zod-openapi'
import { setCookie } from 'hono/cookie'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
} from '@/api/constants'
import { ConflictError, UnauthorizedError } from '@/api/errors'
import type { Env } from '@/api/lib'
import type { postUsersRoute } from '@/api/routes'
import { UserSchema } from '@/api/routes'
import * as UserUseCase from '@/api/usecases'

/**
 * POST /api/users: メールのリンクのトークンで登録を終え、同時にログインする。
 *
 * トークンはボディに入れない。アクセストークンとリフレッシュトークンは HttpOnly の Cookie に
 * 設定し、ボディは登録したユーザーにする。
 *
 * - 登録できた: 201 ユーザー + Set-Cookie（`__Host-access_token`、`__Host-refresh_token`）
 * - UnauthorizedError（リンクを知らない、または期限切れ）: 401 problem
 * - ConflictError（アドレスが登録済み）: 409 problem
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const postUsersRouteHandler: RouteHandler<typeof postUsersRoute, Env> = async (c) => {
  const data = c.req.valid('json')
  try {
    const session = await UserUseCase.createUser({
      token: data.token,
      name: data.name,
      password: data.password,
      userAgent: c.var.userAgent,
    })
    setCookie(c, ACCESS_TOKEN_COOKIE, session.accessToken, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: ACCESS_TOKEN_MAX_AGE,
    })
    setCookie(c, REFRESH_TOKEN_COOKIE, session.refreshToken, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: REFRESH_TOKEN_MAX_AGE,
    })
    return c.json(UserSchema.parse(session.user), 201, { 'Cache-Control': 'no-store' })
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
    if (error instanceof ConflictError) {
      return c.json(
        {
          type: '/problems/conflict',
          title: 'Conflict',
          status: 409,
          detail: error.message,
          instance: c.req.path,
        } as const,
        409,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    throw error
  }
}
