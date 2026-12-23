import type { RouteHandler } from '@hono/zod-openapi'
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

// handler は HTTP と usecase の境目で、次の 3 つを行う。
//
// 1. 入口: `c.req.valid()` は、生成したスキーマで確かめた値を返す（リクエストの門）。値には
//    usecase が求めるブランドが付いているので、そのまま渡す。
// 2. usecase を 1 つ動かす。
// 3. 出口: `.match()` が結果の両方の道を受け取る。値は生成した応答のスキーマを通す（出口の門。
//    契約に書いていないものは API の外に出ない）。エラーには、それぞれステータスと文言を付ける。
//    `switch` に `default` は無い。usecase が新しいエラーを返すようになると、応答を書くまでここが
//    コンパイルエラーになる。

/**
 * POST /api/users: メールのリンクのトークンで登録を終え、同時にログインする。
 *
 * メールアドレスはリクエストに無い。リンクを送った先のアドレスを使う。トークンは本文に入れない。
 * アクセストークンとリフレッシュトークンは HttpOnly の Cookie に入れ、本文は登録したユーザーに
 * する。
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
 *   else リンクを知らない、使用済み、または期限切れ
 *     U-->>H: EmailVerificationLinkRejected
 *     H-->>C: 401 problem
 *   else アドレスが登録済み
 *     U-->>H: EmailAlreadyRegistered
 *     H-->>C: 409 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const postUsersRouteHandler: RouteHandler<typeof postUsersRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return UserUseCase.createUser({
    token: data.token,
    name: data.name,
    password: data.password,
  }).match(
    (session) => {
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
    },
    (error) => {
      switch (error.type) {
        case 'EmailVerificationLinkRejected':
          return c.json(
            {
              type: '/problems/unauthorized',
              title: 'Unauthorized',
              status: 401,
              detail: 'リンクが無効か、期限が切れています。',
              instance: c.req.path,
            } as const,
            401,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'EmailAlreadyRegistered':
          return c.json(
            {
              type: '/problems/conflict',
              title: 'Conflict',
              status: 409,
              detail: 'このメールアドレスはすでに登録されています。',
              instance: c.req.path,
            } as const,
            409,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'DatabaseError':
          // oxlint-disable-next-line no-console
          console.error('データベースエラー', error.cause)
          return c.json(
            {
              type: '/problems/internal-server-error',
              title: 'Internal Server Error',
              status: 500,
              detail: '予期しないエラーが発生しました。',
              instance: c.req.path,
            } as const,
            500,
            { 'Content-Type': 'application/problem+json' },
          )
      }
    },
  )
}
