import type { RouteHandler } from '@hono/zod-openapi'

import type { Env } from '@/api/lib'
import type { postEmailVerificationsRoute } from '@/api/routes'
import * as EmailVerificationUseCase from '@/api/usecases'

/**
 * POST /api/email-verifications: アドレスにリンクをメールで送り、登録を始める。
 *
 * 応答は 202 で、仕事の終わりを待たない。アドレスを調べるのもメールを送るのも、応答を返したあとに
 * 行う（`waitUntil`）。応答の内容からも、かかる時間からも、アドレスにアカウントがあるかどうかは
 * 分からない。仕事が失敗したらログに出す。応答はもう返しているし、クライアントに伝えると、何が
 * 見つかったのかまで伝わってしまう。
 *
 * メールのリンクの行き先は、このリクエストの origin。OAuth のコールバックの URL と同じ作り方で、
 * Worker に届くのは自分のルートへのリクエストだけ。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as postEmailVerificationsRouteHandler
 *   participant U as EmailVerificationUseCase
 *   C->>H: POST /api/email-verifications { email }
 *   H-->>C: 202（本文なし）
 *   H->>U: createEmailVerification（応答の後）
 *   alt 完了
 *     U-->>H: 完了（メールを送った）
 *   else TooManyMails / DatabaseError / MailError
 *     U-->>H: 失敗
 *     Note over H: ログに出す
 *   end
 * ```
 */
export const postEmailVerificationsRouteHandler: RouteHandler<
  typeof postEmailVerificationsRoute,
  Env
> = (c) => {
  const data = c.req.valid('json')
  c.executionCtx.waitUntil(
    EmailVerificationUseCase.createEmailVerification({
      email: data.email,
      origin: new URL(c.req.url).origin,
    }).match(
      () => undefined,
      (error) => {
        switch (error.type) {
          case 'TooManyMails':
            console.warn('メールを送りませんでした（同じ宛先への回数制限）')
            return undefined
          case 'DatabaseError':
            console.error('データベースエラー', error.cause)
            return undefined
          case 'MailError':
            console.error('メールエラー', error.cause)
            return undefined
        }
      },
    ),
  )
  return c.body(null, 202, { 'Cache-Control': 'no-store' })
}
