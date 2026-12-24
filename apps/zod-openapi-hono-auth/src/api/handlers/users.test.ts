import {
  internalServerProblem,
  send,
  sessionCookies,
  unauthorizedProblem,
  validationProblem,
} from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { ConflictError, DatabaseError, UnauthorizedError } from '@/api/errors'
import * as UserUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const json = { token: 'f'.repeat(64), name: 'Taro', password: 'correct-horse' }
const user = {
  id: 'tz4a98xxat96iws9zmbrgj3a',
  name: 'Taro',
  email: 'taro@example.com',
  totpEnabled: false,
}
const session = { user, accessToken: 'access-token', refreshToken: 'refresh-token' }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/users', () => {
  test('201: ユーザーを返し、ログインの 2 つの Cookie を付け、キャッシュさせない', async () => {
    vi.mocked(UserUseCase.createUser).mockResolvedValue(session)
    const res = await send('POST', '/api/users', { json })
    expect(res.status).toBe(201)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual(sessionCookies(session))
    await expect(res.json()).resolves.toStrictEqual(user)
  })

  test('トークンは本文に入れず、スキーマに無い項目は落とす', async () => {
    const stored = { ...user, hashedPassword: '$2b$10$hash' }
    vi.mocked(UserUseCase.createUser).mockResolvedValue({ ...session, user: stored })
    const res = await send('POST', '/api/users', { json })
    await expect(res.json()).resolves.toStrictEqual(user)
  })

  test('usecase に検証済みの入力を渡す: 名前は前後の空白を除き、アドレスは受け取らない', async () => {
    vi.mocked(UserUseCase.createUser).mockResolvedValue(session)
    await send('POST', '/api/users', {
      json: { ...json, name: '  Taro  ', email: 'someone-else@example.com' },
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(UserUseCase.createUser).toHaveBeenCalledExactlyOnceWith({
      ...json,
      userAgent: 'Mozilla/5.0',
    })
  })

  test('UnauthorizedError（リンクが無効・期限切れ）: 401 の problem を返し、Cookie は付けない', async () => {
    vi.mocked(UserUseCase.createUser).mockRejectedValue(
      new UnauthorizedError('リンクが無効か、期限が切れています。'),
    )
    const res = await send('POST', '/api/users', { json })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(
      unauthorizedProblem('/api/users', 'リンクが無効か、期限が切れています。'),
    )
  })

  test('ConflictError: 409 の problem をエラーのメッセージ付きで返し、Cookie は付けない', async () => {
    vi.mocked(UserUseCase.createUser).mockRejectedValue(
      new ConflictError('このメールアドレスはすでに登録されています。'),
    )
    const res = await send('POST', '/api/users', { json })
    expect(res.status).toBe(409)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual({
      type: '/problems/conflict',
      title: 'Conflict',
      status: 409,
      detail: 'このメールアドレスはすでに登録されています。',
      instance: '/api/users',
    })
  })

  test('DatabaseError: 原因を明かさない 500 の problem を返し、原因はログに出す', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(UserUseCase.createUser).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('POST', '/api/users', { json })
    expect(res.status).toBe(500)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/users'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })

  test('想定外のエラー: 500 の problem を返し、エラーをログに出す', async () => {
    const failure = new TypeError('a bug')
    vi.mocked(UserUseCase.createUser).mockRejectedValue(failure)
    const res = await send('POST', '/api/users', { json })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/users'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('想定外のエラー', failure)
  })

  test.each([
    ['空の名前', { ...json, name: '   ' }, [{ field: 'name', message: '名前を入力してください' }]],
    [
      '51 文字の名前',
      { ...json, name: 'a'.repeat(51) },
      [{ field: 'name', message: '名前は50文字以内で入力してください' }],
    ],
    [
      '65 文字のトークン',
      { ...json, token: 'f'.repeat(65) },
      [{ field: 'token', message: 'Too big: expected string to have <=64 characters' }],
    ],
    [
      '7 文字のパスワード',
      { ...json, password: '1234567' },
      [{ field: 'password', message: 'パスワードは8文字以上で入力してください' }],
    ],
    [
      '73 文字のパスワード',
      { ...json, password: 'a'.repeat(73) },
      [
        { field: 'password', message: 'パスワードは72文字以内で入力してください' },
        { field: 'password', message: 'パスワードは72バイト以内で入力してください' },
      ],
    ],
    [
      '25 文字で 72 バイトを超えるパスワード',
      { ...json, password: 'あ'.repeat(25) },
      [{ field: 'password', message: 'パスワードは72バイト以内で入力してください' }],
    ],
    [
      '項目が 1 つも無い本文',
      {},
      [
        { field: 'token', message: 'Invalid input: expected string, received undefined' },
        { field: 'name', message: '名前は文字列で入力してください' },
        { field: 'password', message: 'パスワードは文字列で入力してください' },
      ],
    ],
  ])(
    '%s: 問題のある項目付きの 422 の problem を返し、usecase は呼ばない',
    async (_name, body, errors) => {
      const res = await send('POST', '/api/users', { json: body })
      expect(res.status).toBe(422)
      expect(res.headers.get('Content-Type')).toBe('application/problem+json')
      await expect(res.json()).resolves.toStrictEqual(validationProblem('/api/users', errors))
      expect(UserUseCase.createUser).not.toHaveBeenCalled()
    },
  )

  test('別サイトからのフォーム送信は usecase の前に 403 で止める', async () => {
    const res = await send('POST', '/api/users', {
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    })
    expect(res.status).toBe(403)
    expect(UserUseCase.createUser).not.toHaveBeenCalled()
  })
})
