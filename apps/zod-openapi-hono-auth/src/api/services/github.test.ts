import { stubFetch } from '@test/fetch'
import { describe, expect, test, vi } from 'vite-plus/test'

import { OauthProviderError } from '@/api/errors'

import { createGithubAuthorization, readGithubAccount } from './github'

const TOKEN_URL = 'https://github.com/login/oauth/access_token'
const USER_URL = 'https://api.github.com/user'
const EMAILS_URL = 'https://api.github.com/user/emails'

const redirectUri = 'http://localhost:8787/api/oauth/github/callback'
const input = { code: 'the-code', verifier: 'the-verifier', redirectUri }
const emails = [{ email: 'octocat@github.com', primary: true, verified: true }]
const github = {
  [TOKEN_URL]: { access_token: 'gho_token' },
  [USER_URL]: { id: 583231, login: 'octocat', name: 'Octo Cat' },
  [EMAILS_URL]: emails,
}

/** 読み取りが失敗したときの OauthProviderError の `cause`。 */
async function readCause() {
  const error = await readGithubAccount(input).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(OauthProviderError)
  return error instanceof OauthProviderError ? error.cause : undefined
}

describe('createGithubAuthorization', () => {
  test('クライアント・コールバック・スコープを入れた認可画面の URL を作る', async () => {
    const authorization = await createGithubAuthorization({ redirectUri })
    const url = new URL(authorization.url)
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/login/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: 'github-client-id',
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state: authorization.state,
      code_challenge: expect.any(String),
      code_challenge_method: 'S256',
    })
  })

  test('state と verifier はそれぞれ 256bit の乱数で、呼ぶたびに新しい', async () => {
    const first = await createGithubAuthorization({ redirectUri })
    const second = await createGithubAuthorization({ redirectUri })
    expect(first.state).toMatch(/^[0-9a-f]{64}$/u)
    expect(first.verifier).toMatch(/^[0-9a-f]{64}$/u)
    expect(first.state).not.toBe(first.verifier)
    expect(second.state).not.toBe(first.state)
    expect(second.verifier).not.toBe(first.verifier)
  })

  test('URL に載るのは verifier の SHA-256（S256）で、verifier そのものではない', async () => {
    const authorization = await createGithubAuthorization({ redirectUri })
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(authorization.verifier),
    )
    expect(new URL(authorization.url).searchParams.get('code_challenge')).toBe(
      new Uint8Array(digest).toBase64({ alphabet: 'base64url', omitPadding: true }),
    )
    expect(authorization.url).not.toContain(authorization.verifier)
  })

  test('Web Crypto API が無い環境では、チャレンジ無しで進めずに失敗する', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes })
    await expect(createGithubAuthorization({ redirectUri })).rejects.toThrow(
      'expected string, received null',
    )
  })
})

describe('readGithubAccount', () => {
  test('アカウントを読む: 文字列の ID・名前・メールアドレス', async () => {
    stubFetch(github)
    await expect(readGithubAccount(input)).resolves.toStrictEqual({
      githubId: '583231',
      login: 'octocat',
      name: 'Octo Cat',
      emails,
    })
  })

  test('交換ではクライアント・コード・PKCE の verifier・同じコールバック URL を送る', async () => {
    const requests = stubFetch(github)
    await readGithubAccount(input)
    expect(requests[0]).toMatchObject({ url: TOKEN_URL, method: 'POST' })
    expect(JSON.parse(requests[0]?.body ?? '')).toStrictEqual({
      client_id: 'github-client-id',
      client_secret: 'github-client-secret',
      code: 'the-code',
      code_verifier: 'the-verifier',
      redirect_uri: redirectUri,
    })
  })

  test('2 回の読み取りは GitHub のアクセストークンを Bearer トークンとして送る', async () => {
    const requests = stubFetch(github)
    await readGithubAccount(input)
    expect(requests.map((request) => request.url)).toStrictEqual([TOKEN_URL, USER_URL, EMAILS_URL])
    expect(requests[1]?.headers.get('Authorization')).toBe('Bearer gho_token')
    expect(requests[2]?.headers.get('Authorization')).toBe('Bearer gho_token')
  })

  test('どのリクエストもリダイレクトを追わず、タイムアウトを持つ', async () => {
    const requests = stubFetch(github)
    await readGithubAccount(input)
    expect(requests.map((request) => request.redirect)).toStrictEqual([
      'manual',
      'manual',
      'manual',
    ])
    expect(requests.every((request) => request.hasSignal)).toBe(true)
  })

  test('GitHub に届かないときは、原因を持った OauthProviderError になる', async () => {
    stubFetch({})
    expect(await readCause()).toStrictEqual(new TypeError(`fetch failed: ${TOKEN_URL}`))
  })

  test('拒否された交換（エラー入りの 200）は、ステータスと本文を持った OauthProviderError になる', async () => {
    stubFetch({ ...github, [TOKEN_URL]: { error: 'bad_verification_code' } })
    expect(await readCause()).toBe(
      'POST /login/oauth/access_token: 200 {"error":"bad_verification_code"}',
    )
  })

  test('JSON でない応答は OauthProviderError になる', async () => {
    stubFetch({ ...github, [TOKEN_URL]: new Response('<html>', { status: 502 }) })
    expect(await readCause()).toBe('POST /login/oauth/access_token: 502 <html>')
  })

  test('200 でも JSON でない応答は、パースのエラーを原因に持つ OauthProviderError になる', async () => {
    stubFetch({ ...github, [TOKEN_URL]: new Response('<html>') })
    await expect(readCause()).resolves.toBeInstanceOf(SyntaxError)
  })

  test('想定外の /user は、ステータスだけを持った OauthProviderError になる（本文は個人情報）', async () => {
    stubFetch({
      ...github,
      [USER_URL]: Response.json({ message: 'Bad credentials' }, { status: 401 }),
    })
    expect(await readCause()).toBe('GET /user: 401')
  })

  test('想定外の /user/emails は、ステータスだけを持った OauthProviderError になる', async () => {
    stubFetch({
      ...github,
      [EMAILS_URL]: Response.json({ message: 'Resource not accessible' }, { status: 403 }),
    })
    expect(await readCause()).toBe('GET /user/emails: 403')
  })
})
