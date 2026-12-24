import type { RouteHandler } from '@hono/zod-openapi'

import type { Env } from '@/api/lib'
import type { postEmailVerificationsRoute } from '@/api/routes'
import * as EmailVerificationUseCase from '@/api/usecases'

/**
 * POST /api/email-verifications: アドレスにリンクをメールで送り、登録を始める。
 *
 * 応答は 202 で、仕事の終わりを待たない。アドレスを調べるのもメールを送るのも、応答の後に行う
 * （`waitUntil`）。応答の内容からも、かかった時間からも、そのアドレスにアカウントがあるか
 * どうかは分からない。
 *
 * 仕事の失敗は、ここで受けてログに出す。handler はもう応答を返しているので、投げられたエラーは
 * `app.onError` に届かず、受けなければ誰にも知られずに消える。
 *
 * メールのリンクは、このリクエストの origin に向ける。OAuth のコールバックの URL と同じ作り方。
 * Worker に届くのは、自分のルートへのリクエストだけ。
 *
 * - 受け付けた: 202（本文なし）
 * - 応答の後の DatabaseError / MailError: ログに出す。応答は変わらない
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
    }).catch((error: unknown) => {
      console.error('メールを送れませんでした', error)
    }),
  )
  return c.body(null, 202, { 'Cache-Control': 'no-store' })
}
