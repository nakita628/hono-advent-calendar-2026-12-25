import { stubFetch } from '@test/fetch'
import { enableTotp, signUp } from '@test/users'
import { assert, describe, expect, test, vi } from 'vite-plus/test'

import { ConflictError, DatabaseError, OauthProviderError, UnauthorizedError } from '@/api/errors'
import { db } from '@/api/infra'
import * as JwtService from '@/api/services/jwt'
import * as UserService from '@/api/services/users'
import { userRefreshTokenFamily, users } from '@/db'

import {
  createGithubAuthorization,
  createGithubSession,
  createGoogleAuthorization,
  createGoogleSession,
} from './oauth'
import { createSession } from './sessions'
import { deleteMe } from './users'

const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const GITHUB_USER_URL = 'https://api.github.com/user'
const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_USER_URL = 'https://openidconnect.googleapis.com/v1/userinfo'

const github = {
  [GITHUB_TOKEN_URL]: { access_token: 'gho_token' },
  [GITHUB_USER_URL]: { id: 583231, login: 'octocat', name: 'Octo Cat' },
  [GITHUB_EMAILS_URL]: [{ email: 'Octocat@GitHub.com', primary: true, verified: true }],
}

const google = {
  [GOOGLE_TOKEN_URL]: { access_token: 'ya29.token' },
  [GOOGLE_USER_URL]: {
    sub: '110169484474386276334',
    name: 'Hanako Yamada',
    email: 'Hanako@Example.com',
    email_verified: true,
  },
}

const githubCallback = {
  code: 'the-code',
  state: 'the-state',
  expectedState: 'the-state',
  verifier: 'the-verifier',
  redirectUri: 'http://localhost:8787/api/oauth/github/callback',
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
}

const googleCallback = {
  ...githubCallback,
  redirectUri: 'http://localhost:8787/api/oauth/google/callback',
}

/** ログインした結果（2 段階目を求められていないもの）の持ち主。データベースにある内容。 */
async function readUserOf(session: Awaited<ReturnType<typeof createGithubSession>>) {
  assert(session.type === 'session')
  const { userId } = await JwtService.verifyAccessToken({ token: session.accessToken })
  return UserService.readUserById({ userId })
}

async function countFamilies() {
  const rows = await db.select({ id: userRefreshTokenFamily.id }).from(userRefreshTokenFamily)
  return rows.length
}

async function countUsers() {
  const rows = await db.select({ id: users.id }).from(users)
  return rows.length
}

describe('createGithubAuthorization', () => {
  test('新しい state と verifier で GitHub の認可 URL を作る', async () => {
    const authorization = await createGithubAuthorization({
      redirectUri: githubCallback.redirectUri,
    })
    expect(authorization.url).toContain('https://github.com/login/oauth/authorize?')
    expect(authorization.url).toContain(`state=${authorization.state}`)
    expect(authorization.verifier).toMatch(/^[0-9a-f]{64}$/u)
  })
})

describe('createGithubSession', () => {
  test('アクセストークンはログインした端末を示す。User-Agent はそのログインに残る', async () => {
    stubFetch(github)
    const session = await createGithubSession(githubCallback)
    assert(session.type === 'session')
    const { deviceId } = await JwtService.verifyAccessToken({ token: session.accessToken })
    await expect(
      db
        .select({ id: userRefreshTokenFamily.id, userAgent: userRefreshTokenFamily.userAgent })
        .from(userRefreshTokenFamily),
    ).resolves.toStrictEqual([{ id: deviceId, userAgent: githubCallback.userAgent }])
  })

  test('初回のログインは、確認済みのプライマリのアドレスでユーザーを登録してログインする', async () => {
    stubFetch(github)
    const session = await createGithubSession(githubCallback)
    assert(session.type === 'session')
    await expect(readUserOf(session)).resolves.toStrictEqual({
      id: expect.any(String),
      name: 'Octo Cat',
      email: 'octocat@github.com',
      totpEnabled: false,
    })
    await expect(
      JwtService.verifyRefreshToken({ token: session.refreshToken }),
    ).resolves.toBeDefined()
  })

  test('交換では、コールバックの code と verifier を送る', async () => {
    const requests = stubFetch(github)
    await createGithubSession(githubCallback)
    expect(JSON.parse(requests[0]?.body ?? '')).toMatchObject({
      code: 'the-code',
      code_verifier: 'the-verifier',
      redirect_uri: githubCallback.redirectUri,
    })
  })

  test('2 回目のログインは、GitHub のアドレスが変わっていても同じユーザーになる', async () => {
    stubFetch(github)
    const first = await readUserOf(await createGithubSession(githubCallback))
    stubFetch({
      ...github,
      [GITHUB_EMAILS_URL]: [{ email: 'new@example.com', primary: true, verified: true }],
    })
    const second = await readUserOf(await createGithubSession(githubCallback))
    expect(second).toStrictEqual(first)
    await expect(countUsers()).resolves.toBe(1)
  })

  test('同じアカウントの初回のログインが同時に 2 つ来ても、どちらも同じユーザーでログインする', async () => {
    stubFetch(github)
    const [first, second] = await Promise.all([
      createGithubSession(githubCallback),
      createGithubSession(githubCallback),
    ])
    expect(await readUserOf(second)).toStrictEqual(await readUserOf(first))
    await expect(countUsers()).resolves.toBe(1)
  })

  test('初回のログインの競合に負けたコールバックは、相手が登録したユーザーを使う', async () => {
    stubFetch(github)
    const first = await readUserOf(await createGithubSession(githubCallback))
    // 競争に負けた側が、勝った側の書き込み前に見た状態。このアカウントのユーザーは無く、
    // アドレスも空いている。
    vi.spyOn(UserService, 'readUserByGithubId').mockResolvedValueOnce(undefined)
    vi.spyOn(UserService, 'readUserByEmail').mockResolvedValueOnce(undefined)
    const second = await readUserOf(await createGithubSession(githubCallback))
    expect(second).toStrictEqual(first)
    await expect(countUsers()).resolves.toBe(1)
  })

  test('退会後に同じアカウントでログインすると、新しいユーザーを登録する', async () => {
    stubFetch(github)
    const first = await readUserOf(await createGithubSession(githubCallback))
    await deleteMe({ userId: first?.id ?? '' })
    const second = await readUserOf(await createGithubSession(githubCallback))
    expect(second?.id).not.toBe(first?.id)
  })

  test('state が一致しないと UnauthorizedError になり、GitHub には問い合わせない', async () => {
    const requests = stubFetch(github)
    await expect(
      createGithubSession({ ...githubCallback, expectedState: 'another-state' }),
    ).rejects.toStrictEqual(new UnauthorizedError('state が一致しません。'))
    expect(requests).toStrictEqual([])
  })

  test('code の無いコールバック（ユーザーが拒否した）は UnauthorizedError になる', async () => {
    stubFetch(github)
    await expect(
      createGithubSession({ ...githubCallback, code: undefined }),
    ).rejects.toBeInstanceOf(UnauthorizedError)
  })

  test('GitHub の失敗は OauthProviderError になり、ユーザーは登録されない', async () => {
    stubFetch({ ...github, [GITHUB_TOKEN_URL]: { error: 'bad_verification_code' } })
    await expect(createGithubSession(githubCallback)).rejects.toBeInstanceOf(OauthProviderError)
    await expect(countUsers()).resolves.toBe(0)
  })

  test('確認済みのアドレスが無いアカウントは UnauthorizedError になり、ユーザーは登録されない', async () => {
    stubFetch({
      ...github,
      [GITHUB_EMAILS_URL]: [{ email: 'octocat@github.com', primary: true, verified: false }],
    })
    await expect(createGithubSession(githubCallback)).rejects.toStrictEqual(
      new UnauthorizedError('このアカウントには確認済みのメールアドレスがありません。'),
    )
    await expect(countUsers()).resolves.toBe(0)
  })

  test('パスワードで登録済みのアドレスは ConflictError になる（アカウントは連携しない）', async () => {
    await signUp({ name: 'Taro', email: 'octocat@github.com', password: 'correct-horse' })
    stubFetch(github)
    await expect(createGithubSession(githubCallback)).rejects.toStrictEqual(
      new ConflictError('このメールアドレスはすでに登録されています。'),
    )
    await expect(countUsers()).resolves.toBe(1)
  })

  test('確認と書き込みの間に取られたアドレスも、同じ ConflictError になる', async () => {
    await signUp({ name: 'Taro', email: 'octocat@github.com', password: 'correct-horse' })
    vi.spyOn(UserService, 'readUserByEmail').mockResolvedValue(undefined)
    stubFetch(github)
    await expect(createGithubSession(githubCallback)).rejects.toStrictEqual(
      new ConflictError('このメールアドレスはすでに登録されています。'),
    )
  })

  test('書き込みの DatabaseError はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserService, 'createGithubUser').mockRejectedValue(failure)
    stubFetch(github)
    await expect(createGithubSession(githubCallback)).rejects.toBe(failure)
  })

  test('GitHub ログインのユーザーにはパスワードが無く、パスワードではログインできない', async () => {
    stubFetch(github)
    await createGithubSession(githubCallback)
    await expect(
      createSession({
        email: 'octocat@github.com',
        password: 'correct-horse',
        userAgent: undefined,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError)
  })

  test('2 段階認証が有効なユーザーは、まだログインにならない: 2 段階目のトークンだけを返す', async () => {
    stubFetch(github)
    const user = await readUserOf(await createGithubSession(githubCallback))
    assert(user !== undefined)
    await enableTotp(user.id)
    const session = await createGithubSession(githubCallback)
    expect(session).toStrictEqual({
      type: 'second-factor',
      secondFactor: 'totp',
      secondFactorToken: expect.any(String),
    })
    assert(session.type === 'second-factor')
    await expect(
      JwtService.verifySecondFactorToken({ token: session.secondFactorToken }),
    ).resolves.toStrictEqual({ userId: user.id })
    // ログイン（系列）は、初回のログインの 1 つのまま。
    await expect(countFamilies()).resolves.toBe(1)
  })
})

describe('createGoogleAuthorization', () => {
  test('新しい state と verifier で Google の認可 URL を作る', async () => {
    const authorization = await createGoogleAuthorization({
      redirectUri: googleCallback.redirectUri,
    })
    expect(authorization.url).toContain('https://accounts.google.com/o/oauth2/v2/auth?')
    expect(authorization.url).toContain(`state=${authorization.state}`)
    expect(authorization.verifier).toMatch(/^[0-9a-f]{64}$/u)
  })
})

describe('createGoogleSession', () => {
  test('アクセストークンはログインした端末を示す。User-Agent はそのログインに残る', async () => {
    stubFetch(google)
    const session = await createGoogleSession(googleCallback)
    assert(session.type === 'session')
    const { deviceId } = await JwtService.verifyAccessToken({ token: session.accessToken })
    await expect(
      db
        .select({ id: userRefreshTokenFamily.id, userAgent: userRefreshTokenFamily.userAgent })
        .from(userRefreshTokenFamily),
    ).resolves.toStrictEqual([{ id: deviceId, userAgent: googleCallback.userAgent }])
  })

  test('初回のログインは、確認済みのアドレスでユーザーを登録してログインする', async () => {
    stubFetch(google)
    const session = await createGoogleSession(googleCallback)
    assert(session.type === 'session')
    await expect(readUserOf(session)).resolves.toStrictEqual({
      id: expect.any(String),
      name: 'Hanako Yamada',
      email: 'hanako@example.com',
      totpEnabled: false,
    })
    await expect(
      JwtService.verifyRefreshToken({ token: session.refreshToken }),
    ).resolves.toBeDefined()
  })

  test('交換では、コールバックの code と verifier を送る', async () => {
    const requests = stubFetch(google)
    await createGoogleSession(googleCallback)
    expect(Object.fromEntries(new URLSearchParams(requests[0]?.body))).toMatchObject({
      code: 'the-code',
      code_verifier: 'the-verifier',
      redirect_uri: googleCallback.redirectUri,
    })
  })

  test('2 回目のログインは同じユーザーになる', async () => {
    stubFetch(google)
    const first = await readUserOf(await createGoogleSession(googleCallback))
    const second = await readUserOf(await createGoogleSession(googleCallback))
    expect(second).toStrictEqual(first)
    await expect(countUsers()).resolves.toBe(1)
  })

  test('同じアカウントの初回のログインが同時に 2 つ来ても、どちらも同じユーザーでログインする', async () => {
    stubFetch(google)
    const [first, second] = await Promise.all([
      createGoogleSession(googleCallback),
      createGoogleSession(googleCallback),
    ])
    expect(await readUserOf(second)).toStrictEqual(await readUserOf(first))
    await expect(countUsers()).resolves.toBe(1)
  })

  test('初回のログインの競合に負けたコールバックは、相手が登録したユーザーを使う', async () => {
    stubFetch(google)
    const first = await readUserOf(await createGoogleSession(googleCallback))
    // 競争に負けた側が、勝った側の書き込み前に見た状態。このアカウントのユーザーは無く、
    // アドレスも空いている。
    vi.spyOn(UserService, 'readUserByGoogleSub').mockResolvedValueOnce(undefined)
    vi.spyOn(UserService, 'readUserByEmail').mockResolvedValueOnce(undefined)
    const second = await readUserOf(await createGoogleSession(googleCallback))
    expect(second).toStrictEqual(first)
    await expect(countUsers()).resolves.toBe(1)
  })

  test('state が一致しないと UnauthorizedError になり、Google には問い合わせない', async () => {
    const requests = stubFetch(google)
    await expect(
      createGoogleSession({ ...googleCallback, state: 'another-state' }),
    ).rejects.toStrictEqual(new UnauthorizedError('state が一致しません。'))
    expect(requests).toStrictEqual([])
  })

  test('Google の失敗は OauthProviderError になり、ユーザーは登録されない', async () => {
    stubFetch({ ...google, [GOOGLE_TOKEN_URL]: { error: 'invalid_grant' } })
    await expect(createGoogleSession(googleCallback)).rejects.toBeInstanceOf(OauthProviderError)
    await expect(countUsers()).resolves.toBe(0)
  })

  test('Google が確認していないアドレスは UnauthorizedError になり、ユーザーは登録されない', async () => {
    stubFetch({
      ...google,
      [GOOGLE_USER_URL]: { ...google[GOOGLE_USER_URL], email_verified: false },
    })
    await expect(createGoogleSession(googleCallback)).rejects.toStrictEqual(
      new UnauthorizedError('このアカウントには確認済みのメールアドレスがありません。'),
    )
    await expect(countUsers()).resolves.toBe(0)
  })

  test('別のプロバイダーで登録済みのアドレスは ConflictError になる（アカウントは連携しない）', async () => {
    stubFetch({
      ...github,
      [GITHUB_EMAILS_URL]: [{ email: 'hanako@example.com', primary: true, verified: true }],
    })
    await createGithubSession(githubCallback)
    stubFetch(google)
    await expect(createGoogleSession(googleCallback)).rejects.toStrictEqual(
      new ConflictError('このメールアドレスはすでに登録されています。'),
    )
    await expect(countUsers()).resolves.toBe(1)
  })

  test('確認と書き込みの間に取られたアドレスも、同じ ConflictError になる', async () => {
    await signUp({ name: 'Taro', email: 'hanako@example.com', password: 'correct-horse' })
    vi.spyOn(UserService, 'readUserByEmail').mockResolvedValue(undefined)
    stubFetch(google)
    await expect(createGoogleSession(googleCallback)).rejects.toStrictEqual(
      new ConflictError('このメールアドレスはすでに登録されています。'),
    )
  })

  test('書き込みの DatabaseError はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserService, 'createGoogleUser').mockRejectedValue(failure)
    stubFetch(google)
    await expect(createGoogleSession(googleCallback)).rejects.toBe(failure)
  })

  test('2 段階認証が有効なユーザーは、まだログインにならない: 2 段階目のトークンだけを返す', async () => {
    stubFetch(google)
    const user = await readUserOf(await createGoogleSession(googleCallback))
    assert(user !== undefined)
    await enableTotp(user.id)
    const session = await createGoogleSession(googleCallback)
    expect(session).toStrictEqual({
      type: 'second-factor',
      secondFactor: 'totp',
      secondFactorToken: expect.any(String),
    })
    assert(session.type === 'second-factor')
    await expect(
      JwtService.verifySecondFactorToken({ token: session.secondFactorToken }),
    ).resolves.toStrictEqual({ userId: user.id })
    // ログイン（系列）は、初回のログインの 1 つのまま。
    await expect(countFamilies()).resolves.toBe(1)
  })
})
