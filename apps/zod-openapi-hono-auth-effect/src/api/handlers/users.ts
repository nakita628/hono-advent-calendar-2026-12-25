import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'
import { setCookie } from 'hono/cookie'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
} from '@/api/constants'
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
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as postUsersRouteHandler
 *   participant U as UserUseCase
 *   C->>H: POST /api/users { token, name, password }
 *   H->>U: createUser
 *   alt 登録した
 *     U-->>H: user, accessToken, refreshToken
 *     H-->>C: 201 user + Set-Cookie（__Host-access_token, __Host-refresh_token）
 *   else リンクを知らない、または期限切れ
 *     U-->>H: UnauthorizedError
 *     H-->>C: 401 problem
 *   else その間にアドレスが登録された
 *     U-->>H: ConflictError
 *     H-->>C: 409 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const postUsersRouteHandler: RouteHandler<typeof postUsersRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return Effect.runPromise(
    Effect.matchEffect(
      UserUseCase.createUser({
        token: data.token,
        name: data.name,
        password: data.password,
        userAgent: c.var.userAgent,
      }),
      {
        onSuccess: (session) => {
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
          return Effect.succeed(
            c.json(UserSchema.parse(session.user), 201, { 'Cache-Control': 'no-store' }),
          )
        },
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('UnauthorizedError', (unauthorized) =>
              Effect.succeed(
                c.json(
                  {
                    type: '/problems/unauthorized',
                    title: 'Unauthorized',
                    status: 401,
                    detail: unauthorized.message,
                    instance: c.req.path,
                  } as const,
                  401,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
            Match.tag('ConflictError', (conflict) =>
              Effect.succeed(
                c.json(
                  {
                    type: '/problems/conflict',
                    title: 'Conflict',
                    status: 409,
                    detail: conflict.message,
                    instance: c.req.path,
                  } as const,
                  409,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
            Match.tag('DatabaseError', (failure) =>
              Effect.logError('データベースエラー', failure.cause).pipe(
                Effect.as(
                  c.json(
                    {
                      type: '/problems/internal-server-error',
                      title: 'Internal Server Error',
                      status: 500,
                      detail: '予期しないエラーが発生しました。',
                      instance: c.req.path,
                    } as const,
                    500,
                    { 'Content-Type': 'application/problem+json' },
                  ),
                ),
              ),
            ),
            Match.exhaustive,
          ),
      },
    ),
  )
}
