import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'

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
 *   else DatabaseError / MailError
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
    Effect.runPromise(
      Effect.matchEffect(
        EmailVerificationUseCase.createEmailVerification({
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
