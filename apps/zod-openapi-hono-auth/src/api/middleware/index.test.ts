import {
  DELETED_SESSION_COOKIES,
  internalServerProblem,
  login,
  send,
  sessionCookies,
  signExpiredAccessToken,
  unauthorizedProblem,
} from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, InvalidTokenError } from '@/api/errors'
import * as JwtService from '@/api/services/jwt'
import * as UseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const user = {
  id: 'tz4a98xxat96iws9zmbrgj3a',
  name: 'Taro',
  email: 'taro@example.com',
  totpEnabled: false,
}
const refreshed = {
  userId: user.id,
  deviceId: 'rf9a2b3c4d5e6f7g8h9i0j1k',
  accessToken: 'new-access',
  refreshToken: 'new-refresh',
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(UseCase.readMe).mockResolvedValue(user)
})

describe('clientInfo ミドルウェア', () => {
  const json = { email: 'taro@example.com', password: 'correct-horse' }

  test.each([
    ['そのまま渡す', 'Mozilla/5.0', 'Mozilla/5.0'],
    ['長いものは、先頭の 512 文字にする', 'a'.repeat(513), 'a'.repeat(512)],
  ])('User-Agent を handler に渡す: %s', async (_name, header, userAgent) => {
    await send('POST', '/api/session', { json, headers: { 'User-Agent': header } })
    expect(UseCase.createSession).toHaveBeenCalledExactlyOnceWith({ ...json, userAgent })
  })

  test('User-Agent が無くても、リクエストは断らない', async () => {
    await send('POST', '/api/session', { json })
    expect(vi.mocked(UseCase.createSession).mock.calls).toStrictEqual([
      [{ ...json, userAgent: undefined }],
    ])
  })
})

describe('auth ミドルウェア', () => {
  test('有効なアクセストークンはそのユーザーで通し、リフレッシュトークンには触れない', async () => {
    const { userId, cookies } = await login()
    const res = await send('GET', '/api/me', {
      cookies: { ...cookies, '__Host-refresh_token': 'refresh-token' },
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    expect(UseCase.readMe).toHaveBeenCalledExactlyOnceWith({ userId })
    expect(UseCase.refreshSession).not.toHaveBeenCalled()
  })

  test('Cookie が無い: 401 の problem を返し、キャッシュさせず、2 つの Cookie を消す', async () => {
    const res = await send('GET', '/api/me')
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem('/api/me'))
    expect(UseCase.readMe).not.toHaveBeenCalled()
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('通らないアクセストークンでリフレッシュトークンが無い: 同じ 401 を返し、警告をログに出す', async () => {
    const res = await send('GET', '/api/me', { cookies: { '__Host-access_token': 'not-a-jwt' } })
    expect(res.status).toBe(401)
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem('/api/me'))
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      '不正なアクセストークン',
      new InvalidTokenError({ reason: 'invalid' }),
    )
  })

  test('期限切れのアクセストークンは普通に起きる: 警告無しで 401', async () => {
    const res = await send('GET', '/api/me', {
      cookies: { '__Host-access_token': await signExpiredAccessToken() },
    })
    expect(res.status).toBe(401)
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('アクセストークンが無くリフレッシュトークンがある: ログインを続け、2 つの Cookie を付け直して通す', async () => {
    vi.mocked(UseCase.refreshSession).mockResolvedValue(refreshed)
    const res = await send('GET', '/api/me', {
      cookies: { '__Host-refresh_token': 'refresh-token' },
    })
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie()).toStrictEqual(sessionCookies(refreshed))
    await expect(res.json()).resolves.toStrictEqual(user)
    expect(UseCase.refreshSession).toHaveBeenCalledExactlyOnceWith({
      refreshToken: 'refresh-token',
    })
    expect(UseCase.readMe).toHaveBeenCalledExactlyOnceWith({ userId: user.id })
  })

  test('ログインを続けたときも、handler はどの端末かを知っている', async () => {
    vi.mocked(UseCase.refreshSession).mockResolvedValue(refreshed)
    vi.mocked(UseCase.readDevices).mockResolvedValue([])
    await send('GET', '/api/me/devices', { cookies: { '__Host-refresh_token': 'refresh-token' } })
    expect(UseCase.readDevices).toHaveBeenCalledExactlyOnceWith({
      userId: refreshed.userId,
      deviceId: refreshed.deviceId,
    })
  })

  test('期限切れのアクセストークンとリフレッシュトークン: 画面は期限切れに気づかない', async () => {
    vi.mocked(UseCase.refreshSession).mockResolvedValue(refreshed)
    const res = await send('GET', '/api/me', {
      cookies: {
        '__Host-access_token': await signExpiredAccessToken(),
        '__Host-refresh_token': 'refresh-token',
      },
    })
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie()).toStrictEqual(sessionCookies(refreshed))
  })

  test.each(['expired', 'invalid'] as const)(
    'リフレッシュトークンが %s: 401 の problem を返し、2 つの Cookie を消す',
    async (reason) => {
      vi.mocked(UseCase.refreshSession).mockRejectedValue(new InvalidTokenError({ reason }))
      const res = await send('GET', '/api/me', {
        cookies: { '__Host-refresh_token': 'refresh-token' },
      })
      expect(res.status).toBe(401)
      expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
      await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem('/api/me'))
      expect(UseCase.readMe).not.toHaveBeenCalled()
    },
  )

  test('更新中の DatabaseError: 500 の problem を返し、Cookie は残す（障害でログアウトさせない）', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(UseCase.refreshSession).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('GET', '/api/me', {
      cookies: { '__Host-refresh_token': 'refresh-token' },
    })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
    expect(UseCase.readMe).not.toHaveBeenCalled()
  })

  test('トークンが原因でない検証のエラー: 通らないトークンとして扱い、エラーをログに出す', async () => {
    const failure = new TypeError('a bug')
    vi.spyOn(JwtService, 'verifyAccessToken').mockRejectedValue(failure)
    const res = await send('GET', '/api/me', { cookies: { '__Host-access_token': 'any' } })
    expect(res.status).toBe(401)
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('不正なアクセストークン', failure)
  })

  test.each([
    ['POST', '/api/email-verifications'],
    ['POST', '/api/users'],
    ['POST', '/api/password-resets'],
    ['PUT', '/api/password'],
    ['POST', '/api/session'],
    ['DELETE', '/api/session'],
    ['POST', '/api/session/second-factor'],
    ['GET', '/api/oauth/github'],
    ['GET', '/api/oauth/github/callback'],
    ['GET', '/api/oauth/google'],
    ['GET', '/api/oauth/google/callback'],
    ['GET', '/api/.well-known/jwks.json'],
  ])('%s %s は公開: 401 を返さず、トークンも見ない', async (method, path) => {
    const verifyAccessToken = vi.spyOn(JwtService, 'verifyAccessToken')
    const res = await send(method, path, {
      cookies: { '__Host-access_token': 'not-a-jwt', '__Host-refresh_token': 'refresh-token' },
    })
    expect(res.status).not.toBe(401)
    expect(verifyAccessToken).not.toHaveBeenCalled()
    expect(UseCase.refreshSession).not.toHaveBeenCalled()
  })

  test.each([
    ['GET', '/api/me'],
    ['DELETE', '/api/me'],
    ['GET', '/api/me/devices'],
    ['DELETE', '/api/me/devices'],
    ['DELETE', '/api/me/devices/rf9a2b3c4d5e6f7g8h9i0j1k'],
    ['POST', '/api/me/totp'],
    ['PUT', '/api/me/totp'],
    ['DELETE', '/api/me/totp'],
  ])('%s %s はログインが要る: 本文やヘッダーを調べる前に 401 を返す', async (method, path) => {
    const res = await send(method, path)
    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem(path))
  })

  test('2 段階目のトークンではログインにならない（アクセストークンの Cookie に入れても）', async () => {
    const res = await send('GET', '/api/me', {
      cookies: {
        '__Host-access_token': await JwtService.signSecondFactorToken({ userId: user.id }),
      },
    })
    expect(res.status).toBe(401)
    expect(UseCase.readMe).not.toHaveBeenCalled()
  })

  test('/api の下の操作でないパスもログインが要る: 後から足した操作も守られる', async () => {
    const res = await send('GET', '/api/admin')
    expect(res.status).toBe(401)
  })
})
