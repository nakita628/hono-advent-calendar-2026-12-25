import {
  DELETED_SESSION_COOKIES,
  internalServerProblem,
  send,
  unauthorizedProblem,
  validationProblem,
} from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, UnauthorizedError } from '@/api/errors'
import * as PasswordResetUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const path = '/api/password'
const json = { token: 'f'.repeat(64), password: 'battery-staple' }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PUT /api/password', () => {
  test('204: このブラウザのログインの 2 つの Cookie を消し、新しい Cookie は付けない', async () => {
    const res = await send('PUT', path, { json })
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    await expect(res.text()).resolves.toBe('')
  })

  test('usecase に、リンクのトークン、新しいパスワード、リクエストの origin を渡す', async () => {
    await send('PUT', path, { json })
    expect(PasswordResetUseCase.updatePassword).toHaveBeenCalledExactlyOnceWith({
      token: json.token,
      password: json.password,
      origin: 'http://localhost',
    })
  })

  test('UnauthorizedError（リンクが無効・使用済み・期限切れ）: 401 の problem を返し、Cookie には触らない', async () => {
    vi.mocked(PasswordResetUseCase.updatePassword).mockRejectedValue(
      new UnauthorizedError('リンクが無効か、期限が切れています。'),
    )
    const res = await send('PUT', path, { json })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(
      unauthorizedProblem(path, 'リンクが無効か、期限が切れています。'),
    )
  })

  test('DatabaseError: 500 の problem を返し、原因をログに出す', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(PasswordResetUseCase.updatePassword).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('PUT', path, { json })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem(path))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })

  test.each([
    [
      '7 文字のパスワード',
      { ...json, password: '1234567' },
      [{ field: 'password', message: 'パスワードは8文字以上で入力してください' }],
    ],
    [
      'トークンの無い本文',
      { password: json.password },
      [{ field: 'token', message: 'Invalid input: expected string, received undefined' }],
    ],
    [
      '65 文字のトークン',
      { ...json, token: 'f'.repeat(65) },
      [{ field: 'token', message: 'Too big: expected string to have <=64 characters' }],
    ],
  ])('%s: 422 の problem を返し、usecase は呼ばない', async (_name, body, errors) => {
    const res = await send('PUT', path, { json: body })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toStrictEqual(validationProblem(path, errors))
    expect(PasswordResetUseCase.updatePassword).not.toHaveBeenCalled()
  })
})
