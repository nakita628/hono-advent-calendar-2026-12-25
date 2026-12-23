/**
 * E2E of the authentication in a browser. It drives the screen and checks the paths a user really
 * takes, and what a real browser adds to them: the DPoP key in IndexedDB, the cookies, the tabs.
 * The fine branches of the API (rotation, reuse detection, the checks of a token or a proof, state
 * and so on) are in the other specs of this directory, which call the API directly.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import * as z from 'zod'

import { newAccount, newClient, PASSWORD, request } from './api.ts'
import type { Provider, User } from './fake-providers.ts'
import { encodeUser } from './fake-providers.ts'
import { APP_ORIGIN, PROVIDER_ORIGIN } from './origins.ts'

function newUser(): User {
  const { id, name, email } = newAccount()
  return { id, name, email }
}

const welcome = (page: Page, name: string) =>
  page.getByRole('heading', { name: `Welcome, ${name}` })
const loginHeading = (page: Page) => page.getByRole('heading', { name: 'Log in' })

async function signup(page: Page, user: User) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Name').fill(user.name)
  await page.getByLabel('Email address').fill(user.email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(welcome(page, user.name)).toBeVisible()
}

async function login(page: Page, input: { email: string; password: string }) {
  await page.getByLabel('Email address').fill(input.email)
  await page.getByLabel('Password').fill(input.password)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
}

/** The value of the refresh token cookie the browser holds. undefined when there is none. */
async function refreshToken(page: Page) {
  const cookies = await page.context().cookies()
  return cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
}

/** Records the calls of the page to the API as `METHOD /path status`, in the order they end. */
function recordCalls(page: Page) {
  const calls: string[] = []
  page.on('response', (response) => {
    const { pathname } = new URL(response.url())
    if (pathname.startsWith('/api/')) {
      calls.push(`${response.request().method()} ${pathname} ${response.status()}`)
    }
  })
  return calls
}

/**
 * Sends the browser to the fake authorization page instead of the one of GitHub / Google, where
 * `user` approves ('deny' denies).
 * The page asks the API for the URL of the provider and goes there. The answer is taken on its way
 * and the host of that URL is swapped: the query the app made stays as it is.
 */
async function useFakeProvider(page: Page, provider: Provider, user: User | 'deny') {
  await page.route(`**/api/oauth/${provider}`, async (route) => {
    const response = await route.fetch()
    // The first try may be the one the server answers with a nonce.
    if (response.status() !== 201) {
      await route.fulfill({ response })
      return
    }
    const authorization = z.object({ url: z.string() }).parse(await response.json())
    const fake = new URL(
      `${PROVIDER_ORIGIN}/${provider}/authorize${new URL(authorization.url).search}`,
    )
    fake.searchParams.set('e2e_user', user === 'deny' ? '' : encodeUser(user))
    await route.fulfill({ response, json: { url: fake.href } })
  })
}

test('sign up, stay logged in after a reload, log out, and log in again', async ({ page }) => {
  const user = newUser()
  await signup(page, user)
  const first = await refreshToken(page)

  // The access token is in memory only. After a reload it is taken again with the refresh token
  // of the cookie, which is rotated on the way.
  await page.reload()
  await expect(welcome(page, user.name)).toBeVisible()
  expect(first).toBeTruthy()
  expect(await refreshToken(page)).not.toBe(first)

  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(loginHeading(page)).toBeVisible()
  await page.reload()
  await expect(loginHeading(page)).toBeVisible()

  await login(page, { email: user.email, password: PASSWORD })
  await expect(welcome(page, user.name)).toBeVisible()
})

test('a wrong password shows an error and does not log in', async ({ page }) => {
  const user = newUser()
  await signup(page, user)
  await page.getByRole('button', { name: 'Log out' }).click()

  await login(page, { email: user.email, password: 'wrong-password' })

  await expect(page.getByRole('alert')).toContainText('Could not log in')
  await expect(loginHeading(page)).toBeVisible()
})

test('signing up with a registered email address says so', async ({ page }) => {
  const user = newUser()
  await signup(page, user)
  await page.getByRole('button', { name: 'Log out' }).click()

  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Name').fill(user.name)
  await page.getByLabel('Email address').fill(user.email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up' }).click()

  await expect(page.getByRole('alert')).toHaveText('This email address is already registered.')
})

test('tokens are left nowhere JavaScript can read (cookies, localStorage, sessionStorage)', async ({
  page,
}) => {
  await signup(page, newUser())

  expect(await page.evaluate(() => document.cookie)).toBe('')
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  const cookies = await page.context().cookies()
  expect(cookies).toMatchObject([
    { name: '__Host-refresh_token', httpOnly: true, secure: true, sameSite: 'Strict', path: '/' },
  ])
})

test('the DPoP key of the browser is kept in IndexedDB, and JavaScript can sign with it but never read it', async ({
  page,
}) => {
  await signup(page, newUser())

  const stored = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open('auth')
      opening.onsuccess = () => {
        resolve(opening.result)
      }
      opening.onerror = () => {
        reject(opening.error ?? new Error('Could not open IndexedDB'))
      }
    })
    const pair = await new Promise<CryptoKeyPair>((resolve, reject) => {
      const reading = database.transaction('keys').objectStore('keys').get('dpop')
      reading.onsuccess = () => {
        resolve(reading.result)
      }
      reading.onerror = () => {
        reject(reading.error ?? new Error('Could not read IndexedDB'))
      }
    })
    return {
      stores: [...database.objectStoreNames],
      type: pair.privateKey.type,
      extractable: pair.privateKey.extractable,
      algorithm: JSON.stringify(pair.privateKey.algorithm),
      usages: pair.privateKey.usages,
      // What a script injected by XSS would try: carrying the private key away.
      exported: await crypto.subtle.exportKey('jwk', pair.privateKey).then(
        () => 'exported',
        (error: unknown) => (error instanceof Error ? error.name : 'failed'),
      ),
      signed: (
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          new Uint8Array(1),
        )
      ).byteLength,
    }
  })

  expect(stored).toEqual({
    stores: ['keys'],
    type: 'private',
    extractable: false,
    algorithm: JSON.stringify({ name: 'ECDSA', namedCurve: 'P-256' }),
    usages: ['sign'],
    exported: 'InvalidAccessError',
    signed: 64,
  })
})

test('two tabs of one login both stay logged in', async ({ page }) => {
  const user = newUser()
  await signup(page, user)

  // Both tabs take a new access token at the same time with a refresh token that works only once.
  const other = await page.context().newPage()
  await Promise.all([page.reload(), other.goto('/')])

  await expect(welcome(page, user.name)).toBeVisible()
  await expect(welcome(other, user.name)).toBeVisible()
})

test('every request is signed for the nonce the server hands out, and one sent after the access token got old takes a new one first', async ({
  page,
}) => {
  await page.clock.install()
  const calls = recordCalls(page)
  const sent: { call: string; authorization: string | undefined; dpop: string | undefined }[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/')) {
      sent.push({
        call: `${request.method()} ${pathname}`,
        authorization: request.headers()['authorization'],
        dpop: request.headers()['dpop'],
      })
    }
  })
  await signup(page, newUser())

  // The laptop sleeps for most of the 5 minutes of the access token, then the user leaves.
  await page.clock.fastForward('04:30')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Delete account' }).click()
  await expect(loginHeading(page)).toBeVisible()

  expect(calls).toEqual([
    // Opening the page: not logged in yet.
    'POST /api/session/refresh 401',
    // The first signed request has no nonce: the server hands one out and the page signs again.
    'POST /api/users 401',
    'POST /api/users 201',
    'GET /api/me 200',
    // The token of the sign-up is old by now: a new one is taken before the request goes out.
    'POST /api/session/refresh 201',
    'DELETE /api/me 204',
  ])
  expect(sent.map((request) => request.call)).toEqual(calls.map((call) => call.slice(0, -4)))
  // Every one of them carries a proof, and a proof is never sent twice.
  expect(sent.every((request) => /^[\w-]+\.[\w-]+\.[\w-]+$/.test(request.dpop ?? ''))).toBe(true)
  expect(new Set(sent.map((request) => request.dpop)).size).toBe(sent.length)
  const [, , , readMe, , deleteMe] = sent
  expect(readMe?.authorization).toMatch(/^DPoP /)
  expect(deleteMe?.authorization).toMatch(/^DPoP /)
  expect(deleteMe?.authorization).not.toBe(readMe?.authorization)
})

test('what the page sent cannot be used from elsewhere: neither the access token, nor the very request once more', async ({
  page,
}) => {
  const reading = page.waitForRequest(
    (request) => request.method() === 'GET' && new URL(request.url()).pathname === '/api/me',
  )
  await signup(page, newUser())
  const headers = await (await reading).allHeaders()
  const accessToken = headers['authorization']?.replace(/^DPoP /, '') ?? ''
  const proof = headers['dpop'] ?? ''
  expect(accessToken).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/)

  // Someone who saw the request (a proxy, a log, a script in the page) tries the token alone, with
  // a key of their own, and with the very proof of the page.
  const alone = await request('GET', '/api/me', { accessToken })
  const otherKey = await request('GET', '/api/me', { client: await newClient(), accessToken })
  const replayed = await request('GET', '/api/me', { accessToken, proof })

  expect(alone.status).toBe(401)
  expect(otherKey.status).toBe(401)
  expect(otherKey.headers.get('WWW-Authenticate')).toBe('DPoP error="invalid_token", algs="ES256"')
  expect(replayed.status).toBe(401)
  expect(replayed.headers.get('WWW-Authenticate')).toBe(
    'DPoP error="invalid_dpop_proof", algs="ES256"',
  )
})

test('a refresh token cookie copied to another browser does not log in there, and the owner stays logged in', async ({
  page,
  browser,
}) => {
  const user = newUser()
  await signup(page, user)

  // The other browser has the cookie but not the key: it makes a key of its own.
  const other = await browser.newContext()
  await other.addCookies(await page.context().cookies())
  const stolen = await other.newPage()
  await stolen.goto('/')

  await expect(loginHeading(stolen)).toBeVisible()
  await other.close()
  await page.reload()
  await expect(welcome(page, user.name)).toBeVisible()
})

for (const [provider, label] of [
  ['github', 'Log in with GitHub'],
  ['google', 'Log in with Google'],
] as const) {
  test(`the "${label}" button logs in, and a reload stays logged in`, async ({ page }) => {
    const user = newUser()
    await useFakeProvider(page, provider, user)
    const callback = page.waitForRequest(`**/api/oauth/${provider}/callback?*`)

    await page.goto('/')
    await page.getByRole('button', { name: label }).click()

    await expect(welcome(page, user.name)).toBeVisible()
    // The browser came back from another site, as it does from the real provider.
    expect((await callback).headers()['referer']).toBe(`${PROVIDER_ORIGIN}/`)
    // Nothing of the login is left in the URL, and the cookies of the start are gone.
    expect(page.url()).toBe(`${APP_ORIGIN}/`)
    expect((await page.context().cookies()).map((cookie) => cookie.name)).toEqual([
      '__Host-refresh_token',
    ])

    await page.reload()
    await expect(welcome(page, user.name)).toBeVisible()
  })
}

test('denying at the provider shows an error and comes back to the login form', async ({
  page,
}) => {
  await useFakeProvider(page, 'github', 'deny')

  await page.goto('/')
  await page.getByRole('button', { name: 'Log in with GitHub' }).click()

  await expect(page.getByRole('alert')).toHaveText('Could not log in with the external account.')
  await expect(loginHeading(page)).toBeVisible()
  expect(await page.context().cookies()).toEqual([])
})

test('after a logout the cookie is gone and the page stays logged out', async ({ page }) => {
  await signup(page, newUser())

  await page.getByRole('button', { name: 'Log out' }).click()

  await expect(loginHeading(page)).toBeVisible()
  expect(await page.context().cookies()).toEqual([])
})

test('after deleting the account, the same email address and password cannot log in', async ({
  page,
}) => {
  const user = newUser()
  await signup(page, user)

  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Delete account' }).click()
  await expect(loginHeading(page)).toBeVisible()

  await login(page, { email: user.email, password: PASSWORD })
  await expect(page.getByRole('alert')).toContainText('Could not log in')
})
