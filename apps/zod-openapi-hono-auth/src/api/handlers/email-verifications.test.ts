import { send, settleBackground, validationProblem } from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, MailError } from '@/api/errors'
import * as EmailVerificationUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const path = '/api/email-verifications'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(EmailVerificationUseCase.createEmailVerification).mockResolvedValue()
})

describe('POST /api/email-verifications', () => {
  test('202: 本文も Cookie も無く、キャッシュさせない。ログインは要らない', async () => {
    const res = await send('POST', path, { json: { email: 'taro@example.com' } })
    expect(res.status).toBe(202)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.text()).resolves.toBe('')
  })

  test('応答は仕事の終わりを待たない（かかった時間から、登録済みかどうかが分からない）', async () => {
    const gate = Promise.withResolvers<void>()
    vi.mocked(EmailVerificationUseCase.createEmailVerification).mockReturnValue(gate.promise)
    const res = await send('POST', path, { json: { email: 'taro@example.com' } })
    expect(res.status).toBe(202)
    // 仕事は `waitUntil` に渡してあるので、応答の後も続く。失敗すればログに出る。
    const failure = new MailError({ cause: 'refused' })
    gate.reject(failure)
    await settleBackground()
    expect(console.error).toHaveBeenCalledExactlyOnceWith('メールを送れませんでした', failure)
  })

  test('usecase に、小文字にしたアドレスと、リクエストの origin を渡す', async () => {
    await send('POST', path, { json: { email: ' Taro@Example.COM ' } })
    await settleBackground()
    expect(EmailVerificationUseCase.createEmailVerification).toHaveBeenCalledExactlyOnceWith({
      email: 'taro@example.com',
      origin: 'http://localhost',
    })
  })

  test.each([
    ['DatabaseError', new DatabaseError({ cause: 'D1 is down' })],
    ['MailError', new MailError({ cause: 'refused' })],
    ['想定外のエラー', new TypeError('a bug')],
  ])('%s でも応答は 202 のまま。エラーはログに出す', async (_name, failure) => {
    vi.mocked(EmailVerificationUseCase.createEmailVerification).mockRejectedValue(failure)
    const res = await send('POST', path, { json: { email: 'taro@example.com' } })
    // `waitUntil` に渡した仕事そのものは失敗しない。
    await expect(settleBackground()).resolves.toBeUndefined()
    expect(res.status).toBe(202)
    await expect(res.text()).resolves.toBe('')
    expect(console.error).toHaveBeenCalledExactlyOnceWith('メールを送れませんでした', failure)
  })

  test.each([
    ['形式の違うアドレス', { email: 'taro' }, 'メールアドレスの形式が正しくありません'],
    [
      '255 文字のアドレス',
      { email: `${'a'.repeat(64)}@${'b'.repeat(186)}.com` },
      'メールアドレスは254文字以内で入力してください',
    ],
    ['アドレスの無い本文', {}, 'Invalid input: expected string, received undefined'],
  ])('%s: 422 の problem を返し、usecase は呼ばない', async (_name, json, message) => {
    const res = await send('POST', path, { json })
    expect(res.status).toBe(422)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    await expect(res.json()).resolves.toMatchObject(
      validationProblem(path, expect.arrayContaining([{ field: 'email', message }])),
    )
    expect(EmailVerificationUseCase.createEmailVerification).not.toHaveBeenCalled()
  })

  test('別サイトからのリクエストは usecase の前に 403 で止める', async () => {
    const res = await send('POST', path, {
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    })
    expect(res.status).toBe(403)
    expect(EmailVerificationUseCase.createEmailVerification).not.toHaveBeenCalled()
  })
})
