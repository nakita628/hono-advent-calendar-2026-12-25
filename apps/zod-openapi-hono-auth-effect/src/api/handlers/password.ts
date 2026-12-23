import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'
import { deleteCookie } from 'hono/cookie'

import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/api/constants'
import type { Env } from '@/api/lib'
import type { putPasswordRoute } from '@/api/routes'
import * as PasswordResetUseCase from '@/api/usecases'

/**
 * PUT /api/password: メールのリンクのトークンで、新しいパスワードを設定する。
 *
 * 終わっても誰もログインしていない。ユーザーのログインはすべて終わっているので、このブラウザの
 * ログインの Cookie も削除する。次のログインは新しいパスワードで行う。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as putPasswordRouteHandler
 *   participant U as PasswordResetUseCase
 *   C->>H: PUT /api/password { token, password }
 *   H->>U: updatePassword
 *   alt 変更した
 *     U-->>H: 完了
 *     H-->>C: 204 + Set-Cookie（ログインの Cookie を 2 つとも削除）
 *   else リンクを知らない、使用済み、または期限切れ
 *     U-->>H: UnauthorizedError
 *     H-->>C: 401 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const putPasswordRouteHandler: RouteHandler<typeof putPasswordRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return Effect.runPromise(
    Effect.matchEffect(
      PasswordResetUseCase.updatePassword({
        token: data.token,
        password: data.password,
        origin: new URL(c.req.url).origin,
      }),
      {
        onSuccess: () => {
          deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
          deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
          return Effect.succeed(c.body(null, 204))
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
