import type { RouteHandler } from '@hono/zod-openapi'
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
 * usecase は 2 通りの結果のどちらかで答える。`noticeNotSent` も成功（パスワードは変わり、それを
 * 知らせるメールだけが送れなかった）。ここでログに出し、応答は同じ 204 にする。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as putPasswordRouteHandler
 *   participant U as PasswordResetUseCase
 *   C->>H: PUT /api/password { token, password }
 *   H->>U: updatePassword
 *   alt 変更した
 *     U-->>H: noticeSent か noticeNotSent（ログに出す）
 *     H-->>C: 204 + Set-Cookie（ログインの Cookie を 2 つとも削除）
 *   else リンクを知らない、使用済み、または期限切れ
 *     U-->>H: PasswordResetLinkRejected
 *     H-->>C: 401 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const putPasswordRouteHandler: RouteHandler<typeof putPasswordRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return PasswordResetUseCase.updatePassword({
    token: data.token,
    password: data.password,
    origin: new URL(c.req.url).origin,
  }).match(
    (changed) => {
      if (changed.type === 'noticeNotSent') {
        // oxlint-disable-next-line no-console
        console.warn('パスワード変更のお知らせメールを送れませんでした', changed.cause)
      }
      deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
      deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
      return c.body(null, 204)
    },
    (error) => {
      switch (error.type) {
        case 'PasswordResetLinkRejected':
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
