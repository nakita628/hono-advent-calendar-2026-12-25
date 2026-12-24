import type { RouteHandler } from '@hono/zod-openapi'

import type { Env } from '@/api/lib'
import type { postPasswordResetsRoute } from '@/api/routes'
import * as PasswordResetUseCase from '@/api/usecases'

/**
 * POST /api/password-resets: パスワードの再設定を頼む。アドレスにリンクをメールで送る。
 *
 * 応答は 202 で、仕事の終わりを待たない。アドレスを調べるのもメールを送るのも、応答の後に行う
 * （`waitUntil`）。応答の内容からも、かかった時間からも、そのアドレスにアカウントがあるか
 * どうかは分からない。
 *
 * 仕事の失敗は、ここで受けてログに出す。handler はもう応答を返しているので、投げられたエラーは
 * `app.onError` に届かず、受けなければ誰にも知られずに消える。
 *
 * - 受け付けた: 202（本文なし）
 * - 応答の後の DatabaseError / MailError: ログに出す。応答は変わらない
 */
export const postPasswordResetsRouteHandler: RouteHandler<typeof postPasswordResetsRoute, Env> = (
  c,
) => {
  const data = c.req.valid('json')
  c.executionCtx.waitUntil(
    PasswordResetUseCase.createPasswordReset({
      email: data.email,
      origin: new URL(c.req.url).origin,
    }).catch((error: unknown) => {
      console.error('メールを送れませんでした', error)
    }),
  )
  return c.body(null, 202, { 'Cache-Control': 'no-store' })
}
