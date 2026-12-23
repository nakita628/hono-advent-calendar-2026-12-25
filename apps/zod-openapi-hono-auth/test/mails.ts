/**
 * 1 つのテストの間、Resend を偽物に差し替えて、送られたメールを集める。`fetch` そのものを
 * 差し替えるので（test/fetch.ts）、Resend の SDK は本物が動く。
 */
import { stubFetch } from './fetch.ts'

/** Resend の API の本文。この API が送るのは、この 5 つだけ。 */
type SentMail = {
  readonly from: string
  readonly to: string
  readonly subject: string
  readonly text: string
  readonly html: string
}

/** テストの RESEND_BASE_URL（test/cloudflare-workers.ts）の、メールを受け付ける URL。 */
const EMAILS_URL = 'https://resend.test/emails'

/**
 * どのメールも受け付ける Resend。
 *
 * @returns それまでに送られたメール（送信順）を読む関数
 */
export function stubResend() {
  const requests = stubFetch({ [EMAILS_URL]: { id: 'mail-id' } })
  return () => requests.map((request): SentMail => JSON.parse(request.body))
}

/** どのメールも断る Resend。 */
export function stubRefusingResend() {
  return stubFetch({
    [EMAILS_URL]: Response.json(
      { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field.' },
      { status: 422 },
    ),
  })
}

/** メールの本文にあるリンクのトークン。リンクが無ければ undefined。 */
export function readLinkToken(mail: SentMail | undefined) {
  return /#token=(?<token>[0-9a-f]{64})\n/u.exec(mail?.text ?? '')?.groups?.['token']
}
