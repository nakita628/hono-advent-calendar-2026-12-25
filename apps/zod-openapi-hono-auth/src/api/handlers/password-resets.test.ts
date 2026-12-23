import { send, settleBackground, validationProblem } from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, MailError } from '@/api/errors'
import * as PasswordResetUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const path = '/api/password-resets'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/password-resets', () => {
  test('202: 本文も Cookie も無く、キャッシュさせない。ログインは要らない', async () => {
    const res = await send('POST', path, { json: { email: 'taro@example.com' } })
    expect(res.status).toBe(202)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.text()).resolves.toBe('')
  })

  test('応答は仕事の終わりを待たない（かかった時間から、登録済みかどうかが分からない）', async () => {
    const gate = Promise.withResolvers<void>()
    vi.mocked(PasswordResetUseCase.createPasswordReset).mockReturnValue(gate.promise)
    const res = await send('POST', path, { json: { email: 'taro@example.com' } })
    expect(res.status).toBe(202)
    gate.resolve()
    await settleBackground()
  })

  test('usecase に、小文字にしたアドレスと、リクエストの origin を渡す', async () => {
    await send('POST', path, { json: { email: ' Taro@Example.COM ' } })
    await settleBackground()
    expect(PasswordResetUseCase.createPasswordReset).toHaveBeenCalledExactlyOnceWith({
      email: 'taro@example.com',
      origin: 'http://localhost',
    })
  })

  test.each([
    [
      'DatabaseError',
      new DatabaseError({ cause: 'D1 is down' }),
      'データベースエラー',
      'D1 is down',
    ],
    ['MailError', new MailError({ cause: 'refused' }), 'メールエラー', 'refused'],
  ])('%s でも応答は 202 のまま。原因はログに出す', async (_name, failure, message, cause) => {
    vi.mocked(PasswordResetUseCase.createPasswordReset).mockRejectedValue(failure)
    const res = await send('POST', path, { json: { email: 'taro@example.com' } })
    await settleBackground()
    expect(res.status).toBe(202)
    await expect(res.text()).resolves.toBe('')
    expect(console.error).toHaveBeenCalledExactlyOnceWith(message, cause)
  })

  test('形式の違うアドレス: 422 の problem を返し、usecase は呼ばない', async () => {
    const res = await send('POST', path, { json: { email: 'taro' } })
    expect(res.status).toBe(422)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    await expect(res.json()).resolves.toStrictEqual(
      validationProblem(path, [
        { field: 'email', message: 'メールアドレスの形式が正しくありません' },
      ]),
    )
    expect(PasswordResetUseCase.createPasswordReset).not.toHaveBeenCalled()
  })
})
