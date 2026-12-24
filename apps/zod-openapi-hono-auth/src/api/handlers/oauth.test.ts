import {
  internalServerProblem,
  secondFactorCookie,
  send,
  sessionCookies,
  validationProblem,
} from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { ConflictError, DatabaseError, OauthProviderError, UnauthorizedError } from '@/api/errors'
import * as OauthUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const session = {
  type: 'session',
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
} as const

/** 認可リクエストの 2 つの Cookie を消す Set-Cookie ヘッダー。 */
const DELETED_OAUTH_COOKIES = [
  '__Host-oauth_state=; Max-Age=0; Path=/; Secure',
  '__Host-oauth_verifier=; Max-Age=0; Path=/; Secure',
]

const providers = [
  {
    name: 'github',
    authorizationUrl: 'https://github.com/login/oauth/authorize?state=the-state',
    createAuthorization: OauthUseCase.createGithubAuthorization,
    createSession: OauthUseCase.createGithubSession,
  },
  {
    name: 'google',
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=the-state',
    createAuthorization: OauthUseCase.createGoogleAuthorization,
    createSession: OauthUseCase.createGoogleSession,
  },
] as const

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe.each(providers)('GET /api/oauth/$name', (provider) => {
  const path = `/api/oauth/${provider.name}`

  test('302: プロバイダーへリダイレクトし、state と verifier を 10 分の Cookie に入れる', async () => {
    vi.mocked(provider.createAuthorization).mockResolvedValue({
      url: provider.authorizationUrl,
      state: 'the-state',
      verifier: 'the-verifier',
    })
    const res = await send('GET', path)
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe(provider.authorizationUrl)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([
      '__Host-oauth_state=the-state; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax',
      '__Host-oauth_verifier=the-verifier; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax',
    ])
  })

  test('コールバック URL はリクエストのオリジンから作る', async () => {
    vi.mocked(provider.createAuthorization).mockResolvedValue({
      url: provider.authorizationUrl,
      state: 'the-state',
      verifier: 'the-verifier',
    })
    await send('GET', path)
    expect(provider.createAuthorization).toHaveBeenCalledExactlyOnceWith({
      redirectUri: `http://localhost/api/oauth/${provider.name}/callback`,
    })
  })

  test('想定外のエラー: 500 の problem を返し、Cookie は付けない', async () => {
    vi.mocked(provider.createAuthorization).mockRejectedValue(new TypeError('a bug'))
    const res = await send('GET', path)
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem(path))
  })
})

describe.each(providers)('GET /api/oauth/$name/callback', (provider) => {
  const path = `/api/oauth/${provider.name}/callback`
  const cookies = { '__Host-oauth_state': 'the-state', '__Host-oauth_verifier': 'the-verifier' }

  test('/ へ 302: ログインの Cookie を付け、トークンを URL に載せない', async () => {
    vi.mocked(provider.createSession).mockResolvedValue(session)
    const res = await send('GET', `${path}?code=the-code&state=the-state`, { cookies })
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('/')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([
      ...DELETED_OAUTH_COOKIES,
      ...sessionCookies(session),
    ])
  })

  test('/second-factor へ 302: 2 段階目が残っているログインには、そのトークンの Cookie だけを付ける', async () => {
    vi.mocked(provider.createSession).mockResolvedValue({
      type: 'second-factor',
      secondFactor: 'totp',
      secondFactorToken: 'second-factor-token',
    })
    const res = await send('GET', `${path}?code=the-code&state=the-state`, { cookies })
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('/second-factor')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([
      ...DELETED_OAUTH_COOKIES,
      secondFactorCookie('second-factor-token'),
    ])
  })

  test('usecase にクエリ、Cookie、開始時と同じコールバック URL を渡す', async () => {
    vi.mocked(provider.createSession).mockResolvedValue(session)
    await send('GET', `${path}?code=the-code&state=the-state`, {
      cookies,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(provider.createSession).toHaveBeenCalledExactlyOnceWith({
      code: 'the-code',
      state: 'the-state',
      expectedState: 'the-state',
      verifier: 'the-verifier',
      redirectUri: `http://localhost${path}`,
      userAgent: 'Mozilla/5.0',
    })
  })

  test('code も Cookie も無いコールバック（ユーザーが拒否）は undefined のまま usecase に渡す', async () => {
    vi.mocked(provider.createSession).mockRejectedValue(
      new UnauthorizedError('state が一致しません。'),
    )
    await send('GET', `${path}?error=access_denied`)
    expect(provider.createSession).toHaveBeenCalledExactlyOnceWith({
      code: undefined,
      state: undefined,
      expectedState: undefined,
      verifier: undefined,
      redirectUri: `http://localhost${path}`,
    })
  })

  test('2048 文字を超える code: 422 の problem を返し、usecase は呼ばない', async () => {
    const res = await send('GET', `${path}?code=${'a'.repeat(2049)}&state=the-state`, { cookies })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toStrictEqual(
      validationProblem(path, [
        { field: 'code', message: 'Too big: expected string to have <=2048 characters' },
      ]),
    )
    expect(provider.createSession).not.toHaveBeenCalled()
  })

  test.each([
    ['UnauthorizedError', new UnauthorizedError('state が一致しません。')],
    ['ConflictError', new ConflictError('このメールアドレスはすでに登録されています。')],
  ])(
    '%s: /?error=oauth へ 302、開始時の Cookie を消し、ログには出さない',
    async (_name, failure) => {
      vi.mocked(provider.createSession).mockRejectedValue(failure)
      const res = await send('GET', `${path}?code=the-code&state=the-state`, { cookies })
      expect(res.status).toBe(302)
      expect(res.headers.get('Location')).toBe('/?error=oauth')
      expect(res.headers.getSetCookie()).toStrictEqual(DELETED_OAUTH_COOKIES)
      expect(console.error).not.toHaveBeenCalled()
    },
  )

  test('OauthProviderError: /?error=oauth へ 302、原因をログに出す', async () => {
    vi.mocked(provider.createSession).mockRejectedValue(
      new OauthProviderError({ cause: 'POST /token: 400 {"error":"invalid_grant"}' }),
    )
    const res = await send('GET', `${path}?code=the-code&state=the-state`, { cookies })
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('/?error=oauth')
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_OAUTH_COOKIES)
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      `${provider.name} エラー`,
      'POST /token: 400 {"error":"invalid_grant"}',
    )
  })

  test('DatabaseError: 500 の problem を返し、開始時の Cookie を消し、ログインの Cookie は付けない', async () => {
    const cause = new Error('D1 is down')
    vi.mocked(provider.createSession).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('GET', `${path}?code=the-code&state=the-state`, { cookies })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_OAUTH_COOKIES)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem(path))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })
})
