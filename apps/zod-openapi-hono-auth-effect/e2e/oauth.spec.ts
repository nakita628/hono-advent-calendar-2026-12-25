/**
 * E2E of the GitHub / Google login. It calls the API of the built Worker like a client that is not
 * a browser, and plays the part of the browser by hand: it starts the login, lets the fake provider
 * decide (e2e/fake-providers.ts) and comes back to the callback with the cookies of the start.
 *
 * What is registered at the real providers (callback URL, permissions) cannot be checked here:
 * check it by hand along the README.
 */
import { createHash } from 'node:crypto'

import { expect, test } from '@playwright/test'
import * as z from 'zod'

import type { Client } from './api.ts'
import {
  accessTokenOf,
  cookieOf,
  getMe,
  leave,
  login,
  newAccount,
  newClient,
  output,
  providerRequests,
  refresh,
  refreshCookie,
  refreshTokenRow,
  request,
  setCookieOf,
  signup,
  userOf,
} from './api.ts'
import type { Provider, User } from './fake-providers.ts'
import { authorize, encodeUser, PROVIDERS } from './fake-providers.ts'
import { APP_ORIGIN } from './origins.ts'

const AUTHORIZATION_ENDPOINTS = {
  github: 'https://github.com/login/oauth/authorize',
  google: 'https://accounts.google.com/o/oauth2/v2/auth',
} as const

const TOKEN_ENDPOINTS = {
  github: 'https://github.com/login/oauth/access_token',
  google: 'https://oauth2.googleapis.com/token',
} as const

const START_COOKIES = ['__Host-oauth_state', '__Host-oauth_verifier', '__Host-oauth_dpop_jkt']

function newUser(override: Partial<User> = {}): User {
  const { id, name, email } = newAccount()
  return { id, name, email, ...override }
}

/** Starts the login like the screen does: a signed POST that answers with the URL of the provider. */
async function start(provider: Provider, client: Client) {
  const res = await request('POST', `/api/oauth/${provider}`, { client })
  const body = z.object({ url: z.string() }).parse(await res.clone().json())
  return {
    res,
    authorizeUrl: new URL(body.url),
    cookies: res.headers.getSetCookie().map((cookie) => cookie.split(';')[0] ?? ''),
  }
}

/**
 * Does what the browser does next: the user approves at the provider ('deny' denies) and the
 * browser comes back to the callback with the cookies of the start.
 * @param options.state - `state` of the callback (the one of the authorization URL when omitted)
 * @param options.cookies - The cookies sent to the callback (the ones of the start when omitted)
 */
async function comeBack(
  provider: Provider,
  started: Awaited<ReturnType<typeof start>>,
  user: User | 'deny',
  options: { readonly state?: string; readonly cookies?: readonly string[] } = {},
) {
  const page = new URL(started.authorizeUrl)
  page.searchParams.set('e2e_user', user === 'deny' ? '' : encodeUser(user))
  const callback = authorize(provider, page)
  if (!callback) throw new Error('The fake provider refused the authorization request')
  if (options.state !== undefined) callback.searchParams.set('state', options.state)
  const res = await request('GET', `${callback.pathname}${callback.search}`, {
    cookie: (options.cookies ?? started.cookies).join('; '),
  })
  return {
    res,
    location: res.headers.get('Location'),
    cookie: refreshCookie(res),
    code: callback.searchParams.get('code') ?? '',
  }
}

/** The whole login of one browser (`client`) as `user`. */
async function oauthLogin(provider: Provider, client: Client, user: User | 'deny') {
  const started = await start(provider, client)
  return { started, ...(await comeBack(provider, started, user)) }
}

/** Gets an access token with the refresh token cookie and reads /api/me. undefined when not logged in. */
async function me(client: Client, cookie: string | undefined) {
  const refreshed = await refresh(client, cookie)
  if (refreshed.status !== 201) return undefined
  const accessToken = await accessTokenOf(refreshed)
  return { accessToken, user: await userOf(await getMe(client, accessToken)) }
}

/** The requests the Worker sent to the provider for one authorization code. */
async function requestsFor(code: string) {
  return (await providerRequests()).filter((sent) => sent.body.includes(code))
}

for (const provider of ['github', 'google'] as const) {
  test.describe(`${provider} login`, () => {
    test('the first login makes the user and logs in', async () => {
      const client = await newClient()
      const user = newUser()

      const { location, cookie } = await oauthLogin(provider, client, user)

      expect(location).toBe('/')
      expect((await me(client, cookie))?.user).toMatchObject({ name: user.name, email: user.email })
    })

    test('the start answers with the authorization URL of the provider', async () => {
      const { res, authorizeUrl } = await start(provider, await newClient())

      expect(res.status).toBe(201)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('DPoP-Nonce')).toMatch(/^\d+\.[\w-]{43}$/)
      expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(
        AUTHORIZATION_ENDPOINTS[provider],
      )
      expect(authorizeUrl.searchParams.get('client_id')).toBe(PROVIDERS[provider].clientId)
      expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
        `${APP_ORIGIN}/api/oauth/${provider}/callback`,
      )
    })

    test('the callback hands over the refresh token cookie only: no token travels in the URL or the body', async () => {
      const { res, location } = await oauthLogin(provider, await newClient(), newUser())

      expect(res.status).toBe(302)
      expect(location).toBe('/')
      expect(await res.text()).toBe('')
      const cookie = setCookieOf(res, '__Host-refresh_token')
      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('Secure')
      expect(cookie).toContain('SameSite=Strict')
      expect(cookie).toContain('Path=/')
      expect(cookie).not.toContain('Domain=')
      expect(cookie).toContain(`Max-Age=${60 * 60 * 24 * 7}`)
    })

    test('the login belongs to the key that started it: no other key can use its cookie', async () => {
      const client = await newClient()

      const { cookie } = await oauthLogin(provider, client, newUser())

      expect((await refreshTokenRow(cookie ?? ''))?.dpopJkt).toBe(client.key.jkt)
      expect((await refresh(await newClient(), cookie)).status).toBe(401)
      expect((await refresh(client, cookie)).status).toBe(201)
    })

    test('the second login is the same user', async () => {
      const user = newUser()
      const first = await newClient()
      const second = await newClient()
      const before = await me(first, (await oauthLogin(provider, first, user)).cookie)

      const after = await me(second, (await oauthLogin(provider, second, user)).cookie)

      expect(before?.user.id).toBeTruthy()
      expect(after?.user.id).toBe(before?.user.id)
    })

    test('two first logins of one account at the same time both log in as the same user', async () => {
      const user = newUser()
      const clients = [await newClient(), await newClient()]

      const logins = await Promise.all(
        clients.map(async (client) =>
          me(client, (await oauthLogin(provider, client, user)).cookie),
        ),
      )

      expect(logins[0]?.user.id).toBeTruthy()
      expect(logins[1]?.user.id).toBe(logins[0]?.user.id)
    })

    test('logging in with the same account after leaving registers a new user', async () => {
      const user = newUser()
      const client = await newClient()
      const before = await me(client, (await oauthLogin(provider, client, user)).cookie)
      await leave(client, before?.accessToken)

      const after = await me(client, (await oauthLogin(provider, client, user)).cookie)

      expect(after?.user.id).toBeTruthy()
      expect(after?.user.id).not.toBe(before?.user.id)
    })

    test('the start keeps state, the PKCE verifier and the thumbprint of the key in __Host- / HttpOnly / Secure / SameSite=Lax cookies of 10 minutes', async () => {
      const client = await newClient()

      const { res } = await start(provider, client)

      const cookies = res.headers.getSetCookie()
      expect(cookies.map((cookie) => cookie.split('=')[0] ?? '').toSorted()).toEqual(
        START_COOKIES.toSorted(),
      )
      for (const cookie of cookies) {
        expect(cookie).toContain('HttpOnly')
        expect(cookie).toContain('Secure')
        expect(cookie).toContain('SameSite=Lax')
        expect(cookie).toContain('Path=/')
        expect(cookie).not.toContain('Domain=')
        expect(cookie).toContain('Max-Age=600')
      }
      expect(cookieOf(res, '__Host-oauth_dpop_jkt')).toBe(`__Host-oauth_dpop_jkt=${client.key.jkt}`)
    })

    test('the authorization request carries state and the S256 challenge of the verifier, never the verifier', async () => {
      const { res, authorizeUrl } = await start(provider, await newClient())

      const state = cookieOf(res, '__Host-oauth_state')?.split('=')[1] ?? ''
      const verifier = cookieOf(res, '__Host-oauth_verifier')?.split('=')[1] ?? ''
      expect(state).toMatch(/^[0-9a-f]{64}$/)
      expect(verifier).toMatch(/^[0-9a-f]{64}$/)
      expect(authorizeUrl.searchParams.get('state')).toBe(state)
      expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256')
      expect(authorizeUrl.searchParams.get('code_challenge')).toBe(
        createHash('sha256').update(verifier).digest('base64url'),
      )
      expect(authorizeUrl.href).not.toContain(verifier)
    })

    test('the token exchange sends the PKCE verifier of the cookie and the same callback URL', async () => {
      const { started, code } = await oauthLogin(provider, await newClient(), newUser())

      const verifier =
        started.cookies
          .find((cookie) => cookie.startsWith('__Host-oauth_verifier='))
          ?.split('=')[1] ?? ''
      const [exchange] = await requestsFor(code)
      expect(exchange?.url).toBe(TOKEN_ENDPOINTS[provider])
      // GitHub takes JSON and Google takes a form.
      const body =
        provider === 'github'
          ? z.record(z.string(), z.string()).parse(JSON.parse(exchange?.body ?? '{}'))
          : Object.fromEntries(new URLSearchParams(exchange?.body))
      expect(verifier).toMatch(/^[0-9a-f]{64}$/)
      expect(body['code_verifier']).toBe(verifier)
      expect(body['redirect_uri']).toBe(`${APP_ORIGIN}/api/oauth/${provider}/callback`)
    })

    test('a state that does not match fails without asking the provider', async () => {
      const client = await newClient()
      const started = await start(provider, client)

      const { location, cookie, code } = await comeBack(provider, started, newUser(), {
        state: 'a-state-of-someone-else',
      })

      expect(location).toBe('/?error=oauth')
      expect(cookie).toBeUndefined()
      expect(await requestsFor(code)).toEqual([])
    })

    for (const missing of START_COOKIES) {
      test(`a callback without the ${missing} cookie fails without asking the provider`, async () => {
        const client = await newClient()
        const started = await start(provider, client)

        const { location, cookie, code } = await comeBack(provider, started, newUser(), {
          cookies: started.cookies.filter((item) => !item.startsWith(`${missing}=`)),
        })

        expect(location).toBe('/?error=oauth')
        expect(cookie).toBeUndefined()
        expect(await requestsFor(code)).toEqual([])
      })
    }

    test('no code (the user denied) fails', async () => {
      const { location, cookie } = await oauthLogin(provider, await newClient(), 'deny')

      expect(location).toBe('/?error=oauth')
      expect(cookie).toBeUndefined()
    })

    test('the cookies of the start are deleted whether the login succeeds or not', async () => {
      const succeeded = await oauthLogin(provider, await newClient(), newUser())
      const failed = await oauthLogin(provider, await newClient(), 'deny')

      for (const { res } of [succeeded, failed]) {
        for (const name of START_COOKIES) {
          expect(setCookieOf(res, name)).toContain(`${name}=;`)
        }
      }
    })

    test('an unverified email address fails', async () => {
      const client = await newClient()

      const { location, cookie } = await oauthLogin(
        provider,
        client,
        newUser({ emailVerified: false }),
      )

      expect(location).toBe('/?error=oauth')
      expect(cookie).toBeUndefined()
    })

    test('an email address registered with a password fails and is not linked', async () => {
      const { account, client } = await signup()

      const { location, cookie } = await oauthLogin(
        provider,
        client,
        newUser({ email: account.email }),
      )

      expect(location).toBe('/?error=oauth')
      expect(cookie).toBeUndefined()
      // The password login is still there, and still the only one.
      expect((await login(client, account)).status).toBe(201)
    })

    test('a login cannot be started from another site, nor by a link', async () => {
      const client = await newClient()

      const crossSite = await request('POST', `/api/oauth/${provider}`, {
        client,
        headers: { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' },
      })
      const link = await request('GET', `/api/oauth/${provider}`)

      expect(crossSite.status).toBe(403)
      expect(crossSite.headers.getSetCookie()).toEqual([])
      expect(link.status).toBe(404)
      expect(link.headers.getSetCookie()).toEqual([])
    })
  })
}

test('an email address registered with another provider fails and is not linked', async () => {
  const user = newUser()
  const client = await newClient()
  await oauthLogin('github', client, user)

  const { location, cookie } = await oauthLogin('google', client, user)

  expect(location).toBe('/?error=oauth')
  expect(cookie).toBeUndefined()
})

test('a user of an external login has no password and cannot log in with one', async () => {
  const user = newUser()
  const client = await newClient()
  await oauthLogin('github', client, user)

  const res = await login(client, { email: user.email, password: 'password123' })

  expect(res.status).toBe(401)
})

for (const { name, provider, fail, log } of [
  {
    name: 'a failed token exchange of GitHub (200 + error)',
    provider: 'github',
    fail: 'token',
    log: (id: string) =>
      `POST /login/oauth/access_token: 200 {"error":"bad_verification_code","e2e_user":"${id}"}`,
  },
  {
    name: '401 of GitHub /user',
    provider: 'github',
    fail: 'user',
    log: (id: string) => `GET /user: 401 {"message":"Bad credentials","e2e_user":"${id}"}`,
  },
  {
    name: '403 of GitHub /user/emails (a GitHub App without the Email addresses permission)',
    provider: 'github',
    fail: 'emails',
    log: (id: string) =>
      `GET /user/emails: 403 {"message":"Resource not accessible by integration","e2e_user":"${id}"}`,
  },
  {
    name: '400 of the token exchange of Google',
    provider: 'google',
    fail: 'token',
    log: (id: string) => `POST /token: 400 {"error":"invalid_grant","e2e_user":"${id}"}`,
  },
  {
    name: '401 of Google userinfo',
    provider: 'google',
    fail: 'user',
    log: (id: string) => `GET /v1/userinfo: 401 {"error":"invalid_token","e2e_user":"${id}"}`,
  },
] as const) {
  test(`${name} fails and logs the status and the body`, async () => {
    const user = newUser({ fail })

    const { location, cookie } = await oauthLogin(provider, await newClient(), user)

    expect(location).toBe('/?error=oauth')
    expect(cookie).toBeUndefined()
    await expect.poll(output).toContain(log(user.id))
  })
}
