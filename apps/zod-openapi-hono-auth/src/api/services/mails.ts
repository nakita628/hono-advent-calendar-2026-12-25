import { Resend } from 'resend'

import { MailError } from '@/api/errors'
import { env } from '@/data'

// Resend のクライアント。`baseUrl` がメールの送り先で、Resend の API か、開発中にその代わりをする
// resend-local のサーバー（RESEND_BASE_URL）。
const resend = new Resend(env.RESEND_API_KEY, {
  baseUrl: env.RESEND_BASE_URL.replace(/\/+$/u, ''),
})

type SendMailInput = {
  /** 宛先のアドレス */
  readonly to: string
  /** 件名 */
  readonly subject: string
  /** 本文（プレーンテキスト） */
  readonly text: string
  /** 本文（HTML） */
  readonly html: string
}

/**
 * Resend でメールを送る。DB にはアクセスしない。
 *
 * 差出人は `MAIL_FROM`。Resend の SDK は失敗を投げずに、エラーのオブジェクトで返す。Resend に
 * 届かないとき（通信の失敗、10 秒たっても応答が無い）も同じ。どれも MailError にする。
 *
 * @returns Resend でのメールの `id`
 * @throws MailError
 */
export async function sendMail(input: SendMailInput) {
  const sent = await resend.emails.send(
    {
      from: env.MAIL_FROM,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    },
    { signal: AbortSignal.timeout(10_000) },
  )
  if (sent.error !== null) {
    throw new MailError({ cause: sent.error })
  }
  return { id: sent.data.id }
}
