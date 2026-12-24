import {
  DELETED_SECOND_FACTOR_COOKIE,
  DELETED_SESSION_COOKIES,
  internalServerProblem,
  secondFactorCookie,
  send,
  sessionCookies,
  tooManyRequestsProblem,
  unauthorizedProblem,
  validationProblem,
} from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, TooManyRequestsError, UnauthorizedError } from '@/api/errors'
import * as SecondFactorUseCase from '@/api/usecases'
import * as SessionUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const json = { email: 'taro@example.com', password: 'correct-horse' }
const user = {
  id: 'tz4a98xxat96iws9zmbrgj3a',
  name: 'Taro',
  email: 'taro@example.com',
  totpEnabled: false,
} as const
const session = {
  type: 'session',
  user,
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
} as const

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/session', () => {
  test('201: ユーザーを返し、ログインの 2 つの Cookie を付け、キャッシュさせない', async () => {
    vi.mocked(SessionUseCase.createSession).mockResolvedValue(session)
    const res = await send('POST', '/api/session', { json })
    expect(res.status).toBe(201)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual(sessionCookies(session))
    await expect(res.json()).resolves.toStrictEqual(user)
  })

  test('202: 2 段階目が残っているログインには、2 段階目の種類と、そのトークンの Cookie だけを返す', async () => {
    vi.mocked(SessionUseCase.createSession).mockResolvedValue({
      type: 'second-factor',
      secondFactor: 'totp',
      secondFactorToken: 'second-factor-token',
    })
    const res = await send('POST', '/api/session', { json })
    expect(res.status).toBe(202)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([secondFactorCookie('second-factor-token')])
    await expect(res.json()).resolves.toStrictEqual({ secondFactor: 'totp' })
  })

  test('usecase に検証済みの入力を渡す: アドレスは小文字、パスワードはそのまま', async () => {
    vi.mocked(SessionUseCase.createSession).mockResolvedValue(session)
    await send('POST', '/api/session', {
      json: { email: ' Taro@Example.COM ', password: ' Pass ' },
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(SessionUseCase.createSession).toHaveBeenCalledExactlyOnceWith({
      email: 'taro@example.com',
      password: ' Pass ',
      userAgent: 'Mozilla/5.0',
    })
  })

  test('UnauthorizedError: 401 の problem をエラーのメッセージ付きで返し、Cookie は付けない', async () => {
    vi.mocked(SessionUseCase.createSession).mockRejectedValue(
      new UnauthorizedError('メールアドレスまたはパスワードが違います。'),
    )
    const res = await send('POST', '/api/session', { json })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(
      unauthorizedProblem('/api/session', 'メールアドレスまたはパスワードが違います。'),
    )
  })

  test('TooManyRequestsError: 429 の problem と、待つ秒数の Retry-After を返す', async () => {
    vi.mocked(SessionUseCase.createSession).mockRejectedValue(
      new TooManyRequestsError({ retryAfter: 60 }),
    )
    const res = await send('POST', '/api/session', { json })
    expect(res.status).toBe(429)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.get('Retry-After')).toBe('60')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(
      tooManyRequestsProblem(
        '/api/session',
        'ログインの試行が多すぎます。1 分ほど待ってからやり直してください。',
      ),
    )
  })

  test('DatabaseError: 500 の problem を返し、原因をログに出す', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(SessionUseCase.createSession).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('POST', '/api/session', { json })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/session'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })

  test('空のパスワード: 422 の problem を返し、usecase は呼ばない', async () => {
    const res = await send('POST', '/api/session', { json: { ...json, password: '' } })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toMatchObject({
      type: '/problems/validation-failed',
      errors: [{ field: 'password', message: 'パスワードを入力してください' }],
    })
    expect(SessionUseCase.createSession).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/session', () => {
  test('204: リフレッシュトークンの Cookie のログインを終わらせ、2 つの Cookie を消す', async () => {
    const res = await send('DELETE', '/api/session', {
      cookies: { '__Host-refresh_token': 'refresh-token' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    expect(SessionUseCase.deleteSession).toHaveBeenCalledExactlyOnceWith({
      refreshToken: 'refresh-token',
    })
  })

  test('Cookie 無しでも 204: 公開の操作で、終わらせるログインが無いだけ', async () => {
    const res = await send('DELETE', '/api/session')
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    expect(SessionUseCase.deleteSession).toHaveBeenCalledExactlyOnceWith({
      refreshToken: undefined,
    })
  })

  test('DatabaseError: 500 の problem を返し、ログアウトをやり直せるよう Cookie は残す', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(SessionUseCase.deleteSession).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('DELETE', '/api/session', {
      cookies: { '__Host-refresh_token': 'refresh-token' },
    })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/session'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })

  test('2048 文字を超えるリフレッシュトークン: 422 の problem を返し、usecase は呼ばない', async () => {
    const res = await send('DELETE', '/api/session', {
      cookies: { '__Host-refresh_token': 'a'.repeat(2049) },
    })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toStrictEqual(
      validationProblem('/api/session', [
        {
          field: '__Host-refresh_token',
          message: 'Too big: expected string to have <=2048 characters',
        },
      ]),
    )
    expect(SessionUseCase.deleteSession).not.toHaveBeenCalled()
  })

  test('別サイトからのログアウトは usecase の前に 403 で止める', async () => {
    const res = await send('DELETE', '/api/session', {
      headers: { Origin: 'https://evil.example' },
    })
    expect(res.status).toBe(403)
    expect(SessionUseCase.deleteSession).not.toHaveBeenCalled()
  })
})

describe('POST /api/session/second-factor', () => {
  const path = '/api/session/second-factor'
  const cookies = { '__Host-second_factor_token': 'second-factor-token' }

  test('201: ユーザーを返し、ログインの 2 つの Cookie を付け、2 段階目のトークンの Cookie を消す', async () => {
    vi.mocked(SecondFactorUseCase.createSessionSecondFactor).mockResolvedValue({
      user: { ...user, totpEnabled: true },
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
    })
    const res = await send('POST', path, { json: { code: '492039' }, cookies })
    expect(res.status).toBe(201)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([
      ...sessionCookies(session),
      DELETED_SECOND_FACTOR_COOKIE,
    ])
    await expect(res.json()).resolves.toStrictEqual({ ...user, totpEnabled: true })
  })

  test.each([
    ['認証アプリのコードは前後の空白を除く', ' 492039 ', '492039'],
    ['リカバリーコードは大文字にする', 'jbsw-y3dp-ehpk-3pxp', 'JBSW-Y3DP-EHPK-3PXP'],
  ])('usecase に、Cookie のトークンとコードを渡す: %s', async (_name, entered, code) => {
    vi.mocked(SecondFactorUseCase.createSessionSecondFactor).mockResolvedValue(session)
    await send('POST', path, {
      json: { code: entered },
      cookies,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(SecondFactorUseCase.createSessionSecondFactor).toHaveBeenCalledExactlyOnceWith({
      secondFactorToken: 'second-factor-token',
      code,
      userAgent: 'Mozilla/5.0',
    })
  })

  test('1 段階目の Cookie が無くても usecase に渡し、その UnauthorizedError が 401 になる', async () => {
    vi.mocked(SecondFactorUseCase.createSessionSecondFactor).mockRejectedValue(
      new UnauthorizedError('ログインし直してください。'),
    )
    const res = await send('POST', path, { json: { code: '492039' } })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(
      unauthorizedProblem(path, 'ログインし直してください。'),
    )
    expect(SecondFactorUseCase.createSessionSecondFactor).toHaveBeenCalledExactlyOnceWith({
      secondFactorToken: undefined,
      code: '492039',
    })
  })

  test('TooManyRequestsError: 429 の problem を、待つ秒数（Retry-After）付きで返す', async () => {
    vi.mocked(SecondFactorUseCase.createSessionSecondFactor).mockRejectedValue(
      new TooManyRequestsError({ retryAfter: 840 }),
    )
    const res = await send('POST', path, { json: { code: '492039' }, cookies })
    expect(res.status).toBe(429)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.get('Retry-After')).toBe('840')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(tooManyRequestsProblem(path))
  })

  test('DatabaseError: 500 の problem を返し、2 段階目のトークンの Cookie は残す', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(SecondFactorUseCase.createSessionSecondFactor).mockRejectedValue(
      new DatabaseError({ cause }),
    )
    const res = await send('POST', path, { json: { code: '492039' }, cookies })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem(path))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })

  test.each([
    ['5 桁の数字', '49203'],
    ['数字と文字の混ざった 6 文字', '49203a'],
    ['空', ''],
  ])('コードの形が違う（%s）: 422 の problem を返し、usecase は呼ばない', async (_name, code) => {
    const res = await send('POST', path, { json: { code }, cookies })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toStrictEqual(
      validationProblem(path, [
        {
          field: 'code',
          message: '6桁のコード、またはリカバリーコードを入力してください',
        },
      ]),
    )
    expect(SecondFactorUseCase.createSessionSecondFactor).not.toHaveBeenCalled()
  })
})
