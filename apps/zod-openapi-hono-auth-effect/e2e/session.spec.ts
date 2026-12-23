/**
 * E2E of the login (POST /api/session), the refresh (POST /api/session/refresh) and the logout
 * (DELETE /api/session). It calls the API of the built Worker like a client that is not a
 * browser: every request is made by hand, with its own DPoP proof.
 */
import { expect, test } from '@playwright/test'

import {
  accessTokenOf,
  decodeJwt,
  elapse,
  getMe,
  login,
  logout,
  newAccount,
  newClient,
  output,
  refresh,
  refreshCookie,
  refreshTokenRow,
  request,
  setCookieOf,
  signup,
  userOf,
} from './api.ts'

const DAY = 24 * 60 * 60 * 1000

/** Matches the warning the server logs for a login (`message { userId: ..., familyId: ... }`). */
function warning(message: string, familyId: string | undefined) {
  return new RegExp(`${message} \\{[^}]*familyId: '${familyId ?? 'no family'}'`)
}

test('the right email address and password log in', async () => {
  const { account, client } = await signup()

  const res = await login(client, account)

  expect(res.status).toBe(201)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect(refreshCookie(res)).toBeDefined()
  const me = await getMe(client, await accessTokenOf(res))
  expect(await userOf(me)).toMatchObject({ name: account.name, email: account.email })
})

test('a wrong password and an unknown email address get the same 401', async () => {
  const { account, client } = await signup()

  const wrongPassword = await login(client, { email: account.email, password: 'wrong' })
  const unknownEmail = await login(client, {
    email: newAccount().email,
    password: account.password,
  })

  expect(wrongPassword.status).toBe(401)
  expect(refreshCookie(wrongPassword)).toBeUndefined()
  expect(unknownEmail.status).toBe(401)
  expect(refreshCookie(unknownEmail)).toBeUndefined()
  expect(await unknownEmail.json()).toEqual(await wrongPassword.json())
})

test('a login without a DPoP proof is 401 and issues nothing, even with the right password', async () => {
  const { account } = await signup()

  const res = await login(undefined, account)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe('DPoP error="invalid_dpop_proof", algs="ES256"')
  expect(refreshCookie(res)).toBeUndefined()
})

test('both tokens of a login are bound to the key that signed its proof', async () => {
  const { account } = await signup()
  const device = await newClient()

  const res = await login(device, account)

  const row = await refreshTokenRow(refreshCookie(res) ?? '')
  expect(row?.dpopJkt).toBe(device.key.jkt)
  expect(decodeJwt(await accessTokenOf(res)).payload['cnf']).toEqual({ jkt: device.key.jkt })
})

test('a refresh issues a new access token and a new refresh token', async () => {
  const { account, client, cookie, accessToken } = await signup()

  const res = await refresh(client, cookie)

  expect(res.status).toBe(201)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect(refreshCookie(res)).toBeDefined()
  expect(refreshCookie(res)).not.toBe(cookie)
  const newAccessToken = await accessTokenOf(res)
  expect(newAccessToken).not.toBe(accessToken)
  expect(decodeJwt(newAccessToken).payload['cnf']).toEqual({ jkt: client.key.jkt })
  expect(await userOf(await getMe(client, newAccessToken))).toMatchObject({ email: account.email })
})

test('refreshing goes on (the new refresh token refreshes next)', async () => {
  const { client, cookie } = await signup()

  const first = await refresh(client, cookie)
  const second = await refresh(client, refreshCookie(first))

  expect(second.status).toBe(201)
})

test('a used refresh token is taken as stolen and revokes the whole login', async () => {
  const { client, cookie } = await signup()
  const row = await refreshTokenRow(cookie)
  // Someone uses it first and gets a new token.
  const stolen = refreshCookie(await refresh(client, cookie))

  // The old token comes again (a reuse).
  const reused = await refresh(client, cookie)

  expect(reused.status).toBe(401)
  expect(setCookieOf(reused, '__Host-refresh_token')).toContain('__Host-refresh_token=;')
  // The new token does not work either.
  expect((await refresh(client, stolen)).status).toBe(401)
  await expect.poll(output).toMatch(warning('refresh token reuse detected', row?.familyId))
})

test('the same refresh token twice at the same time lets one through and revokes the login', async () => {
  const { client, cookie } = await signup()

  const results = await Promise.all([refresh(client, cookie), refresh(client, cookie)])

  expect(results.map((res) => res.status).toSorted((a, b) => a - b)).toEqual([201, 401])
  const survivor = results.find((res) => res.status === 201)
  expect((await refresh(client, survivor && refreshCookie(survivor))).status).toBe(401)
})

test('a reuse revokes that login only: the login of another device stays', async () => {
  const { account, client, cookie } = await signup()
  const device = await newClient()
  const other = refreshCookie(await login(device, account))
  await refresh(client, cookie)
  await refresh(client, cookie)

  expect((await refresh(device, other)).status).toBe(201)
})

test('a refresh without a cookie is 401, and no proof is asked of a visitor who is not logged in', async () => {
  const res = await refresh(undefined, undefined)

  expect(res.status).toBe(401)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  expect(res.headers.get('WWW-Authenticate')).toBeNull()
  expect(refreshCookie(res)).toBeUndefined()
})

test('a refresh with a made-up token is 401', async () => {
  const res = await refresh(await newClient(), '__Host-refresh_token=forged')

  expect(res.status).toBe(401)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  expect(refreshCookie(res)).toBeUndefined()
})

test('a refresh without a DPoP proof is 401 and keeps the cookie: the same token works with a proof', async () => {
  const { client, cookie } = await signup()

  const res = await refresh(undefined, cookie)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe('DPoP error="invalid_dpop_proof", algs="ES256"')
  expect(res.headers.getSetCookie()).toEqual([])
  expect((await refresh(client, cookie)).status).toBe(201)
})

test('a stolen refresh token cookie is useless without the key: another key is refused and the owner stays logged in', async () => {
  const { client, cookie } = await signup()
  const row = await refreshTokenRow(cookie)
  const thief = await newClient()

  const stolen = await refresh(thief, cookie)

  expect(stolen.status).toBe(401)
  expect(refreshCookie(stolen)).toBeUndefined()
  await expect
    .poll(output)
    .toMatch(warning('refresh token presented with another DPoP key', row?.familyId))
  // Nothing was consumed or revoked: the owner goes on with the same token.
  expect((await refresh(client, cookie)).status).toBe(201)
})

test('a used refresh token that comes with another key does not log the owner out', async () => {
  const { client, cookie } = await signup()
  const current = refreshCookie(await refresh(client, cookie))

  // A thief who has no key cannot even trigger the revocation of a reuse.
  const stolen = await refresh(await newClient(), cookie)

  expect(stolen.status).toBe(401)
  expect((await refresh(client, current)).status).toBe(201)
})

test('a refresh token expires 7 days after it was issued', async () => {
  const { cookie } = await signup()

  const row = await refreshTokenRow(cookie)

  expect((row?.expiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0)).toBeGreaterThan(
    7 * DAY - 1000,
  )
  expect((row?.expiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0)).toBeLessThanOrEqual(
    7 * DAY,
  )
})

test('a refresh token expires when it is left unused for 7 days', async () => {
  const first = await signup()
  const second = await signup()

  await elapse(first.cookie, 7 * DAY - 60_000)
  expect((await refresh(first.client, first.cookie)).status).toBe(201)

  await elapse(second.cookie, 7 * DAY + 60_000)
  const expired = await refresh(second.client, second.cookie)
  expect(expired.status).toBe(401)
  expect(setCookieOf(expired, '__Host-refresh_token')).toContain('__Host-refresh_token=;')
})

test('even when refreshing goes on, the login ends 30 days after it started', async () => {
  const { client, cookie } = await signup()

  // Refreshes every 6 days (never hits the 7 days): on day 6, 12, 18 and 24.
  const latest = await [1, 2, 3, 4].reduce(async (previous) => {
    const current = await previous
    await elapse(current, 6 * DAY)
    const res = await refresh(client, current)
    expect(res.status).toBe(201)
    return refreshCookie(res) ?? ''
  }, Promise.resolve(cookie))

  // The token issued on day 24 expires on day 30 (the absolute expiry of the login), not on day 31.
  const last = await refresh(client, latest)
  expect(last.status).toBe(201)
  const maxAge = Number(/Max-Age=(\d+)/.exec(setCookieOf(last, '__Host-refresh_token') ?? '')?.[1])
  expect(maxAge).toBeGreaterThan(6 * 24 * 60 * 60 - 60)
  expect(maxAge).toBeLessThanOrEqual(6 * 24 * 60 * 60)
  const lastCookie = refreshCookie(last) ?? ''
  await elapse(lastCookie, 6 * DAY + 60_000)
  expect((await refresh(client, lastCookie)).status).toBe(401)
})

test('a logout deletes the cookie and the refresh token stops working', async () => {
  const { client, cookie } = await signup()

  const res = await logout(cookie)

  expect(res.status).toBe(204)
  expect(setCookieOf(res, '__Host-refresh_token')).toContain('__Host-refresh_token=;')
  expect((await refresh(client, cookie)).status).toBe(401)
})

test('a logout also stops the refresh token that was already rotated', async () => {
  const { client, cookie } = await signup()
  const rotated = refreshCookie(await refresh(client, cookie))

  await logout(rotated)

  expect((await refresh(client, rotated)).status).toBe(401)
})

test('a logout needs no DPoP proof: it works even when the key of the browser is gone', async () => {
  const { client, cookie } = await signup()

  const res = await request('DELETE', '/api/session', { cookie })

  expect(res.status).toBe(204)
  expect((await refresh(client, cookie)).status).toBe(401)
})

test('a refresh at the same time as a logout is 201 or 401, never an error, and the login ends', async () => {
  const { client, cookie } = await signup()

  const [refreshed, loggedOut] = await Promise.all([refresh(client, cookie), logout(cookie)])

  expect(loggedOut.status).toBe(204)
  expect([201, 401]).toContain(refreshed.status)
  // Whichever came first, neither the old token nor the one the refresh may have issued works.
  expect((await refresh(client, cookie)).status).toBe(401)
  expect((await refresh(client, refreshCookie(refreshed))).status).toBe(401)
})

test('a logout succeeds even when not logged in', async () => {
  expect((await logout(undefined)).status).toBe(204)
})

test('a refresh or a logout from another site (a different Origin) is stopped with 403', async () => {
  const { client, cookie } = await signup()
  const headers = { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }

  const refreshed = await request('POST', '/api/session/refresh', { client, cookie, headers })
  const loggedOut = await request('DELETE', '/api/session', { cookie, headers })

  expect(refreshed.status).toBe(403)
  expect(loggedOut.status).toBe(403)
  // They were only stopped: the token was not consumed and the login did not end.
  expect((await refresh(client, cookie)).status).toBe(201)
})

test('a login posted by a form of another site is stopped with 403', async () => {
  const { account, client } = await signup()

  const res = await request('POST', '/api/session', {
    client,
    headers: {
      'Content-Type': 'text/plain',
      Origin: 'https://evil.example',
      'Sec-Fetch-Site': 'cross-site',
    },
    json: { email: account.email, password: account.password },
  })

  expect(res.status).toBe(403)
  expect(refreshCookie(res)).toBeUndefined()
})
