/**
 * E2E of the sign-up (POST /api/users). It calls the API of the built Worker like a client that
 * is not a browser: every request is made by hand, with its own DPoP proof.
 */
import { expect, test } from '@playwright/test'

import type { Client } from './api.ts'
import {
  accessTokenOf,
  decodeJwt,
  getMe,
  newAccount,
  newClient,
  refreshCookie,
  request,
  setCookieOf,
  userOf,
} from './api.ts'

function signupAs(client: Client | undefined, account: Record<string, unknown>) {
  return request('POST', '/api/users', {
    client,
    json: { name: account['name'], email: account['email'], password: account['password'] },
  })
}

test('signing up returns an access token and logs in at once', async () => {
  const client = await newClient()
  const account = newAccount()

  const res = await signupAs(client, account)

  expect(res.status).toBe(201)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const me = await getMe(client, await accessTokenOf(res))
  expect(await userOf(me)).toMatchObject({ name: account.name, email: account.email })
})

test('the token is of the type DPoP and bound to the key that signed the proof of the sign-up', async () => {
  const client = await newClient()

  const res = await signupAs(client, newAccount())

  expect(await res.clone().json()).toEqual({
    accessToken: expect.any(String),
    tokenType: 'DPoP',
    expiresIn: 300,
  })
  expect(decodeJwt(await accessTokenOf(res)).payload['cnf']).toEqual({ jkt: client.key.jkt })
})

test('the refresh token is not in the body: it comes in a __Host- / HttpOnly / Secure / SameSite=Strict cookie', async () => {
  const res = await signupAs(await newClient(), newAccount())

  const cookie = setCookieOf(res, '__Host-refresh_token')
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('Secure')
  expect(cookie).toContain('SameSite=Strict')
  expect(cookie).toContain('Path=/')
  expect(cookie).not.toContain('Domain=')
  expect(cookie).toContain(`Max-Age=${60 * 60 * 24 * 7}`)
  expect(Object.keys(await res.json()).toSorted()).toEqual([
    'accessToken',
    'expiresIn',
    'tokenType',
  ])
})

test('an email address that is already registered (in another case too) is 409 and issues no token', async () => {
  const client = await newClient()
  const account = newAccount()
  await signupAs(client, account)

  const res = await signupAs(client, { ...account, email: account.email.toUpperCase() })

  expect(res.status).toBe(409)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  expect(await res.json()).toMatchObject({ type: '/problems/conflict', status: 409 })
  expect(refreshCookie(res)).toBeUndefined()
})

test('the same email address signing up twice at the same time makes one user', async () => {
  const client = await newClient()
  const account = newAccount()

  const results = await Promise.all([signupAs(client, account), signupAs(client, account)])

  expect(results.map((res) => res.status).toSorted((a, b) => a - b)).toEqual([201, 409])
})

for (const { name, override, field } of [
  { name: 'a name of spaces only', override: { name: '   ' }, field: 'name' },
  { name: 'a malformed email address', override: { email: 'not-an-email' }, field: 'email' },
  { name: 'a password of 7 characters', override: { password: '1234567' }, field: 'password' },
  // bcrypt only reads the first 72 bytes. A Japanese character is 3 bytes, so 25 of them go over.
  { name: 'a password over 72 bytes', override: { password: 'あ'.repeat(25) }, field: 'password' },
]) {
  test(`${name} is 422 with the offending field`, async () => {
    const res = await signupAs(await newClient(), { ...newAccount(), ...override })

    expect(res.status).toBe(422)
    expect(res.headers.get('Content-Type')).toContain('application/problem+json')
    expect(await res.json()).toMatchObject({
      type: '/problems/validation-failed',
      status: 422,
      errors: [{ field }],
    })
    expect(refreshCookie(res)).toBeUndefined()
  })
}

test('signing up without a DPoP proof is 401 and registers nothing', async () => {
  const account = newAccount()

  const res = await signupAs(undefined, account)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe('DPoP error="invalid_dpop_proof", algs="ES256"')
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  expect(refreshCookie(res)).toBeUndefined()
  // The email address is still free.
  expect((await signupAs(await newClient(), account)).status).toBe(201)
})
