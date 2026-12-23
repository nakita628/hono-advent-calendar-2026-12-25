import { stubFetch } from '@test/fetch'
import { describe, expect, test } from 'vite-plus/test'

import { MailError } from '@/api/errors'

import { sendMail } from './mails'

// テストの環境変数（test/cloudflare-workers.ts）は、送り先が `https://resend.test/`、API キーが
// `re_test`、差出人が `zod-openapi-hono-auth <auth@example.com>`。
const EMAILS_URL = 'https://resend.test/emails'

const mail = {
  to: 'taro@example.com',
  subject: '登録を完了してください',
  text: '次のリンクを開いて、登録を完了してください。',
  html: '<p>次のリンクを開いて、登録を完了してください。</p>',
}

describe('sendMail', () => {
  test('Resend にメールを送り、Resend での id を返す', async () => {
    stubFetch({ [EMAILS_URL]: { id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' } })
    await expect(sendMail(mail)).resolves.toStrictEqual({
      id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794',
    })
  })

  test('送るのは RESEND_BASE_URL の /emails。末尾のスラッシュは重ねない', async () => {
    const requests = stubFetch({ [EMAILS_URL]: { id: 'mail-id' } })
    await sendMail(mail)
    expect(requests.map((request) => `${request.method} ${request.url}`)).toStrictEqual([
      `POST ${EMAILS_URL}`,
    ])
  })

  test('API キーを Bearer で送り、差出人は MAIL_FROM、残りは入力のまま', async () => {
    const requests = stubFetch({ [EMAILS_URL]: { id: 'mail-id' } })
    await sendMail(mail)
    expect(requests[0]?.headers.get('Authorization')).toBe('Bearer re_test')
    expect(requests[0]?.headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(requests[0]?.body ?? '')).toStrictEqual({
      from: 'zod-openapi-hono-auth <auth@example.com>',
      to: 'taro@example.com',
      subject: '登録を完了してください',
      text: '次のリンクを開いて、登録を完了してください。',
      html: '<p>次のリンクを開いて、登録を完了してください。</p>',
    })
  })

  test('応答を待つ時間に上限を付ける（AbortSignal）', async () => {
    const requests = stubFetch({ [EMAILS_URL]: { id: 'mail-id' } })
    await sendMail(mail)
    expect(requests[0]?.hasSignal).toBe(true)
  })

  test('Resend がメールを断ったら、Resend の答えを原因に持つ MailError になる', async () => {
    const refusal = {
      statusCode: 403,
      name: 'validation_error',
      message: 'The example.com domain is not verified.',
    }
    stubFetch({ [EMAILS_URL]: Response.json(refusal, { status: 403 }) })
    const error = await sendMail(mail).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(MailError)
    expect(error).toHaveProperty('cause', refusal)
  })

  test('Resend に届かなくても、投げられるのは MailError', async () => {
    stubFetch({})
    const error = await sendMail(mail).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(MailError)
    expect(error).toHaveProperty('cause', {
      name: 'application_error',
      statusCode: null,
      message: 'Unable to fetch data. The request could not be resolved.',
    })
  })
})
