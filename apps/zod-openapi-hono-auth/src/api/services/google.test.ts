import { stubFetch } from '@test/fetch'
import { describe, expect, test, vi } from 'vite-plus/test'

import { OauthProviderError } from '@/api/errors'

import { createGoogleAuthorization, readGoogleAccount } from './google'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const USER_URL = 'https://openidconnect.googleapis.com/v1/userinfo'

const redirectUri = 'http://localhost:8787/api/oauth/google/callback'
const input = { code: 'the-code', verifier: 'the-verifier', redirectUri }
const google = {
  [TOKEN_URL]: { access_token: 'ya29.token' },
  [USER_URL]: {
    sub: '110169484474386276334',
    name: 'Taro Yamada',
    email: 'taro@example.com',
    email_verified: true,
  },
}

/** 読み取りが失敗したときの OauthProviderError の `cause`。 */
async function readCause() {
  const error = await readGoogleAccount(input).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(OauthProviderError)
  return error instanceof OauthProviderError ? error.cause : undefined
}

describe('createGoogleAuthorization', () => {
  test('クライアント・コールバック・スコープを入れた認可画面の URL を作る', async () => {
    const authorization = await createGoogleAuthorization({ redirectUri })
    const url = new URL(authorization.url)
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: 'google-client-id',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: authorization.state,
      code_challenge: expect.any(String),
      code_challenge_method: 'S256',
    })
  })

  test('state と verifier はそれぞれ 256bit の乱数で、呼ぶたびに新しい', async () => {
    const first = await createGoogleAuthorization({ redirectUri })
    const second = await createGoogleAuthorization({ redirectUri })
    expect(first.state).toMatch(/^[0-9a-f]{64}$/u)
    expect(first.verifier).toMatch(/^[0-9a-f]{64}$/u)
    expect(first.state).not.toBe(first.verifier)
    expect(second.state).not.toBe(first.state)
    expect(second.verifier).not.toBe(first.verifier)
  })

  test('URL に載るのは verifier の SHA-256（S256）で、verifier そのものではない', async () => {
    const authorization = await createGoogleAuthorization({ redirectUri })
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
    await expect(createGoogleAuthorization({ redirectUri })).rejects.toThrow(
      'expected string, received null',
    )
  })
})

describe('readGoogleAccount', () => {
  test('アカウントを読む: ID・名前・メールアドレス・確認済みかどうか', async () => {
    stubFetch(google)
    await expect(readGoogleAccount(input)).resolves.toStrictEqual({
      googleSub: '110169484474386276334',
      name: 'Taro Yamada',
      email: 'taro@example.com',
      emailVerified: true,
    })
  })

  test('ID しか渡さないアカウントは、そのまま読む', async () => {
    stubFetch({ ...google, [USER_URL]: { sub: '110169484474386276334' } })
    await expect(readGoogleAccount(input)).resolves.toStrictEqual({
      googleSub: '110169484474386276334',
      name: undefined,
      email: undefined,
      emailVerified: undefined,
    })
  })

  test('交換ではクライアント・コード・PKCE の verifier・同じコールバック URL を送る', async () => {
    const requests = stubFetch(google)
    await readGoogleAccount(input)
    expect(requests[0]).toMatchObject({ url: TOKEN_URL, method: 'POST' })
    expect(Object.fromEntries(new URLSearchParams(requests[0]?.body))).toStrictEqual({
      client_id: 'google-client-id',
      client_secret: 'google-client-secret',
      code: 'the-code',
      code_verifier: 'the-verifier',
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    })
  })

  test('読み取りは Google のアクセストークンを Bearer トークンとして送る', async () => {
    const requests = stubFetch(google)
    await readGoogleAccount(input)
    expect(requests.map((request) => request.url)).toStrictEqual([TOKEN_URL, USER_URL])
    expect(requests[1]?.headers.get('Authorization')).toBe('Bearer ya29.token')
  })

  test('どのリクエストもリダイレクトを追わず、タイムアウトを持つ', async () => {
    const requests = stubFetch(google)
    await readGoogleAccount(input)
    expect(requests.map((request) => request.redirect)).toStrictEqual(['manual', 'manual'])
    expect(requests.every((request) => request.hasSignal)).toBe(true)
  })

  test('Google に届かないときは、原因を持った OauthProviderError になる', async () => {
    stubFetch({})
    expect(await readCause()).toStrictEqual(new TypeError(`fetch failed: ${TOKEN_URL}`))
  })

  test('拒否された交換は、ステータスと本文を持った OauthProviderError になる', async () => {
    stubFetch({
      ...google,
      [TOKEN_URL]: Response.json({ error: 'invalid_grant' }, { status: 400 }),
    })
    expect(await readCause()).toBe('POST /token: 400 {"error":"invalid_grant"}')
  })

  test('JSON でない応答は OauthProviderError になる', async () => {
    stubFetch({ ...google, [TOKEN_URL]: new Response('<html>', { status: 502 }) })
    expect(await readCause()).toBe('POST /token: 502 <html>')
  })

  test('200 でも JSON でない応答は、パースのエラーを原因に持つ OauthProviderError になる', async () => {
    stubFetch({ ...google, [TOKEN_URL]: new Response('<html>') })
    await expect(readCause()).resolves.toBeInstanceOf(SyntaxError)
  })

  test('想定外の userinfo は、ステータスだけを持った OauthProviderError になる（本文は個人情報）', async () => {
    stubFetch({
      ...google,
      [USER_URL]: Response.json({ error: 'invalid_token' }, { status: 401 }),
    })
    expect(await readCause()).toBe('GET /v1/userinfo: 401')
  })
})
