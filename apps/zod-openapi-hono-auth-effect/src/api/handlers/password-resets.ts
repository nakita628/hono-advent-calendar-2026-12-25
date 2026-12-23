import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'

import type { Env } from '@/api/lib'
import type { postPasswordResetsRoute } from '@/api/routes'
import * as PasswordResetUseCase from '@/api/usecases'

/**
 * POST /api/password-resets: パスワードの再設定をメールで頼む。
 *
 * 応答は 202 で、仕事の終わりを待たない。アドレスを調べるのもメールを送るのも、応答を返したあとに
 * 行う（`waitUntil`）。応答の内容からも、かかる時間からも、アドレスにアカウントがあるかどうかは
 * 分からない。仕事が失敗したらログに出す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as postPasswordResetsRouteHandler
 *   participant U as PasswordResetUseCase
 *   C->>H: POST /api/password-resets { email }
 *   H-->>C: 202（本文なし）
 *   H->>U: createPasswordReset（応答の後）
 *   alt 完了
 *     U-->>H: 完了（メールを送った。アドレスの持ち主がいなければ何もしない）
 *   else DatabaseError / MailError
 *     U-->>H: 失敗
 *     Note over H: ログに出す
 *   end
 * ```
 */
export const postPasswordResetsRouteHandler: RouteHandler<typeof postPasswordResetsRoute, Env> = (
  c,
) => {
  const data = c.req.valid('json')
  c.executionCtx.waitUntil(
    Effect.runPromise(
      Effect.matchEffect(
        PasswordResetUseCase.createPasswordReset({
          email: data.email,
          origin: new URL(c.req.url).origin,
        }),
        {
          onSuccess: () => Effect.void,
          onFailure: (error) =>
            Match.value(error).pipe(
              Match.tag('DatabaseError', (failure) =>
                Effect.logError('データベースエラー', failure.cause),
              ),
              Match.tag('MailError', (failure) => Effect.logError('メールエラー', failure.cause)),
              Match.exhaustive,
            ),
        },
      ),
    ),
  )
  return c.body(null, 202, { 'Cache-Control': 'no-store' })
}
