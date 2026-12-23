import { err, ok, ResultAsync, safeTry } from 'neverthrow'
import { Resend } from 'resend'
import * as z from 'zod'

import { mailError } from '@/api/errors'
import { env } from '@/data'

// Resend のクライアント。`baseUrl` がメールの送り先で、Resend の API か、開発中にその代わりをする
// resend-local のサーバー（RESEND_BASE_URL）。
const resend = new Resend(env.RESEND_API_KEY, {
  baseUrl: env.RESEND_BASE_URL.replace(/\/+$/u, ''),
})

const SendMailInput = z
  .object({
    to: z.string().meta({ description: '宛先のアドレス', example: 'taro@example.com' }),
    subject: z.string().meta({ description: '件名', example: '登録を完了してください' }),
    text: z.string().meta({
      description: '本文（プレーンテキスト）',
      example: '次のリンクを開いて、登録を完了してください。...',
    }),
    html: z.string().meta({
      description: '本文（HTML）',
      example: '<p>次のリンクを開いて、登録を完了してください。...</p>',
    }),
  })
  .readonly()
  .meta({ description: 'メールを送るための入力' })

/**
 * Resend でメールを送る。DB にはアクセスしない。
 *
 * 差出人は `MAIL_FROM`。Resend の SDK は失敗を投げずに、エラーのオブジェクトで返す。10 秒たっても
 * 応答が無いリクエストはあきらめる。どちらも MailError になる。
 *
 * ```mermaid
 * flowchart LR
 *   I["to, subject, text, html"] --> S["resend.emails.send<br/>POST {RESEND_BASE_URL}/emails<br/>from = MAIL_FROM"]
 *   S -- "受け付けた" --> R[メールの id]
 *   S -- "エラー、または 10 秒たっても応答が無い" --> E[MailError]
 * ```
 *
 * @param input.to - 宛先のアドレス
 * @param input.subject - 件名
 * @param input.text - 本文（プレーンテキスト）
 * @param input.html - 本文（HTML）
 * @returns Resend でのメールの `id`。失敗すると MailError
 */
export const sendMail = (input: z.infer<typeof SendMailInput>) =>
  safeTry(async function* () {
    const sent = yield* ResultAsync.fromPromise(
      resend.emails.send(
        {
          from: env.MAIL_FROM,
          to: input.to,
          subject: input.subject,
          text: input.text,
          html: input.html,
        },
        { signal: AbortSignal.timeout(10_000) },
      ),
      (cause) => mailError({ cause }),
    )
    if (sent.error !== null) {
      return err(mailError({ cause: sent.error }))
    }
    return ok({ id: sent.data.id } as const)
  })
