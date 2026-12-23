/**
 * E2E of the verification of the access token (GET /api/me), the leave (DELETE /api/me) and the
 * public keys (GET /api/.well-known/jwks.json). It calls the API of the built Worker like a client
 * that is not a browser.
 *
 * Every forged token below is sent with a valid DPoP proof made for it, so that what the server
 * refuses is the token itself (`invalid_token`). The checks of the proof are in dpop.spec.ts.
 */
import { Buffer } from 'node:buffer'
import { createHmac } from 'node:crypto'

import { expect, test } from '@playwright/test'
import * as z from 'zod'

import { generateKeyPair } from '../scripts/keys.ts'
import {
  decodeJwt,
  getMe,
  leave,
  login,
  logout,
  newClient,
  refresh,
  refreshCookie,
  request,
  secrets,
  setCookieOf,
  signAsServer,
  signEdDsa,
  signup,
  userOf,
} from './api.ts'
import { encodeJson } from './dpop.ts'

const INVALID_TOKEN = 'DPoP error="invalid_token", algs="ES256"'

const JwksSchema = z.object({
  keys: z.array(
    z.object({
      kty: z.literal('OKP'),
      crv: z.literal('Ed25519'),
      x: z.string(),
      kid: z.string(),
      use: z.literal('sig'),
      alg: z.literal('EdDSA'),
    }),
  ),
})

/** Reads the public keys that are served. */
async function readJwks() {
  const res = await request('GET', '/api/.well-known/jwks.json')
  const body: unknown = await res.json()
  return { body, jwks: JwksSchema.parse(body) }
}

test('the access token is a JWT of 5 minutes signed with EdDSA: sub is all it says about the user, and cnf.jkt binds it to the key', async () => {
  const { accessToken, client } = await signup()

  const { header, payload } = decodeJwt(accessToken)

  expect(header).toEqual({ alg: 'EdDSA', typ: 'at+jwt', kid: expect.any(String) })
  expect(Object.keys(payload).toSorted()).toEqual(['aud', 'cnf', 'exp', 'iat', 'iss', 'jti', 'sub'])
  expect(payload).toMatchObject({
    iss: 'zod-openapi-hono-auth-effect',
    aud: 'zod-openapi-hono-auth-effect-api',
    cnf: { jkt: client.key.jkt },
  })
  expect(Number(payload['exp']) - Number(payload['iat'])).toBe(300)
})

test('the public keys (JWKS) are enough to verify the signature of the access token', async () => {
  const { accessToken } = await signup()

  const { jwks } = await readJwks()

  const jwk = jwks.keys.find((key) => key.kid === decodeJwt(accessToken).header['kid'])
  expect(jwk).toBeDefined()
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'OKP', crv: 'Ed25519', x: jwk?.x ?? '' },
    'Ed25519',
    false,
    ['verify'],
  )
  const [header, payload, signature] = accessToken.split('.')
  expect(
    await crypto.subtle.verify(
      'Ed25519',
      key,
      Buffer.from(signature ?? '', 'base64url'),
      Buffer.from(`${header}.${payload}`),
    ),
  ).toBe(true)
})

test('the public keys are served without any private part, even when one was put into JWT_PUBLIC_KEYS by mistake', async () => {
  // e2e/server.ts pastes the retired key into JWT_PUBLIC_KEYS together with its private part (`d`).
  const { retiredPrivateJwk } = await secrets()

  const { body, jwks } = await readJwks()

  expect(jwks.keys.map((key) => key.kid)).toContain(retiredPrivateJwk.kid)
  expect(JSON.stringify(body)).not.toContain(retiredPrivateJwk.d)
  for (const key of z.object({ keys: z.array(z.record(z.string(), z.unknown())) }).parse(body)
    .keys) {
    expect(Object.keys(key).toSorted()).toEqual(['alg', 'crv', 'kid', 'kty', 'use', 'x'])
  }
})

test('the tool of the tests below signs like the server: the same claims give the very same token', async () => {
  const { accessToken, client } = await signup()
  const { payload } = decodeJwt(accessToken)

  // An Ed25519 signature has no random part.
  const resigned = await signAsServer({}, payload)
  const renamed = await signAsServer({}, { ...payload, jti: crypto.randomUUID() })

  expect(resigned).toBe(accessToken)
  expect(renamed).not.toBe(accessToken)
  expect((await getMe(client, renamed)).status).toBe(200)
})

test('while keys are rotated, a token signed with the old key passes as long as its public key is served', async () => {
  const { accessToken, client } = await signup()
  const { retiredPrivateJwk } = await secrets()

  const old = await signEdDsa(
    retiredPrivateJwk,
    { alg: 'EdDSA', typ: 'at+jwt', kid: retiredPrivateJwk.kid },
    decodeJwt(accessToken).payload,
  )

  expect((await getMe(client, old)).status).toBe(200)
})

test('no token is 401 and tells the scheme to use (WWW-Authenticate: DPoP)', async () => {
  const res = await getMe(await newClient(), undefined)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe('DPoP algs="ES256"')
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
})

test('a string that is not a JWT is 401', async () => {
  const res = await getMe(await newClient(), 'not-a-jwt')

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
})

for (const scheme of ['Bearer', 'Basic']) {
  test(`the scheme ${scheme} does not pass: a token bound to a key is not accepted as a plain one`, async () => {
    const { accessToken, client } = await signup()

    const res = await request('GET', '/api/me', {
      client,
      proofOptions: { accessToken },
      headers: { Authorization: `${scheme} ${accessToken}` },
    })

    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe('DPoP algs="ES256"')
  })
}

test('a token with a rewritten payload (the signature does not match) does not pass', async () => {
  const { accessToken, client } = await signup()
  const other = await signup()
  const [header, , signature] = accessToken.split('.')
  const tampered = [header, other.accessToken.split('.')[1], signature].join('.')

  const res = await getMe(client, tampered)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('a token signed with another key does not pass, even with the real kid', async () => {
  const { accessToken, client } = await signup()
  const { header, payload } = decodeJwt(accessToken)
  const attacker = await generateKeyPair()

  const forged = await signEdDsa(attacker.privateJwk, header, payload)

  const res = await getMe(client, forged)
  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('a token with an unknown kid does not pass', async () => {
  const { accessToken, client } = await signup()
  const attacker = await generateKeyPair()

  const forged = await signEdDsa(
    attacker.privateJwk,
    { alg: 'EdDSA', typ: 'at+jwt', kid: attacker.privateJwk.kid },
    decodeJwt(accessToken).payload,
  )

  const res = await getMe(client, forged)
  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('a token signed with the public key as an HMAC secret (alg confusion) does not pass', async () => {
  const { accessToken, client } = await signup()
  const { header, payload } = decodeJwt(accessToken)
  const publicKey = (await readJwks()).jwks.keys.find((key) => key.kid === header['kid'])

  const signingInput = `${encodeJson({ ...header, alg: 'HS256' })}.${encodeJson(payload)}`
  const forged = `${signingInput}.${createHmac(
    'sha256',
    Buffer.from(publicKey?.x ?? '', 'base64url'),
  )
    .update(signingInput)
    .digest('base64url')}`

  const res = await getMe(client, forged)
  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('an unsigned token (alg: none) does not pass', async () => {
  const { accessToken, client } = await signup()
  const { header, payload } = decodeJwt(accessToken)

  const unsigned = `${encodeJson({ ...header, alg: 'none' })}.${encodeJson(payload)}.`

  const res = await getMe(client, unsigned)
  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

for (const { name, claims } of [
  { name: 'another issuer (iss)', claims: { iss: 'someone-else' } },
  { name: 'another audience (aud)', claims: { aud: 'another-api' } },
  { name: 'no expiry (exp)', claims: { exp: undefined } },
  { name: 'no subject (sub)', claims: { sub: undefined } },
  { name: 'a subject that is not a user ID (sub)', claims: { sub: 'admin' } },
  { name: 'an issue time in the future (iat)', claims: { iat: 4102444800, exp: 4102445100 } },
  { name: 'a start time in the future (nbf)', claims: { nbf: 4102444800 } },
  { name: 'no key it is bound to (cnf)', claims: { cnf: undefined } },
  { name: 'a cnf without a thumbprint (jkt)', claims: { cnf: {} } },
]) {
  test(`a token with ${name} does not pass, even with the right signature`, async () => {
    const { accessToken, client } = await signup()

    const other = await signAsServer({}, { ...decodeJwt(accessToken).payload, ...claims })

    const res = await getMe(client, other)
    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
  })
}

for (const { name, header } of [
  { name: 'no typ', header: { typ: undefined } },
  { name: 'the typ of an ordinary JWT', header: { typ: 'JWT' } },
  { name: 'the typ of a DPoP proof', header: { typ: 'dpop+jwt' } },
]) {
  test(`a token with ${name} in the header does not pass, even with the right signature`, async () => {
    const { accessToken, client } = await signup()

    const other = await signAsServer(header, decodeJwt(accessToken).payload)

    const res = await getMe(client, other)
    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
  })
}

test('an access token past its expiry does not pass', async () => {
  const { accessToken, client } = await signup()
  const { payload } = decodeJwt(accessToken)
  const now = Math.floor(Date.now() / 1000)

  // Issued 5 minutes and one second ago, and one issued a minute ago for comparison.
  const expired = await signAsServer({}, { ...payload, iat: now - 301, exp: now - 1 })
  const fresh = await signAsServer({}, { ...payload, iat: now - 60, exp: now + 240 })

  expect((await getMe(client, fresh)).status).toBe(200)
  const res = await getMe(client, expired)
  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('an access token that was already issued works until it expires even after a logout (it cannot be revoked, which is why it is short-lived)', async () => {
  const { accessToken, client, cookie } = await signup()

  await logout(cookie)

  expect((await getMe(client, accessToken)).status).toBe(200)
})

test('leaving deletes the cookie and stops the access token and every login at once', async () => {
  const { account, accessToken, client, cookie } = await signup()
  const device = await newClient()
  const other = refreshCookie(await login(device, account))

  const res = await leave(client, accessToken)

  expect(res.status).toBe(204)
  expect(setCookieOf(res, '__Host-refresh_token')).toContain('__Host-refresh_token=;')
  const me = await getMe(client, accessToken)
  expect(me.status).toBe(401)
  expect(me.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
  expect((await refresh(client, cookie)).status).toBe(401)
  expect((await refresh(device, other)).status).toBe(401)
  expect((await login(client, account)).status).toBe(401)
})

test('a refresh at the same time as a leave is 201 or 401, never an error, and the login ends', async () => {
  const { accessToken, client, cookie } = await signup()

  const [refreshed, left] = await Promise.all([refresh(client, cookie), leave(client, accessToken)])

  expect(left.status).toBe(204)
  expect([201, 401]).toContain(refreshed.status)
  expect((await refresh(client, cookie)).status).toBe(401)
  expect((await refresh(client, refreshCookie(refreshed))).status).toBe(401)
})

test('the email address of a user who has left can sign up again as a new user', async () => {
  const { account, accessToken, client } = await signup()
  const before = await userOf(await getMe(client, accessToken))
  await leave(client, accessToken)

  const res = await request('POST', '/api/users', {
    client,
    json: { name: account.name, email: account.email, password: account.password },
  })

  expect(res.status).toBe(201)
  const body = z.object({ accessToken: z.string() }).parse(await res.json())
  const after = await userOf(await getMe(client, body.accessToken))
  expect(after.id).not.toBe(before.id)
})

test('leaving without a token is 401 (WWW-Authenticate: DPoP)', async () => {
  const res = await leave(await newClient(), undefined)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe('DPoP algs="ES256"')
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
})

test('leaving with a string that is not a JWT is 401', async () => {
  const res = await leave(await newClient(), 'not-a-jwt')

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('a refresh token cookie alone cannot leave (the access token is required)', async () => {
  const { accessToken, client, cookie } = await signup()

  const res = await request('DELETE', '/api/me', { client, cookie })

  expect(res.status).toBe(401)
  expect((await getMe(client, accessToken)).status).toBe(200)
})

test('leaving from another site (a different Origin) is stopped with 403', async () => {
  const { accessToken, client } = await signup()

  const res = await request('DELETE', '/api/me', {
    client,
    accessToken,
    headers: { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' },
  })

  expect(res.status).toBe(403)
  expect((await getMe(client, accessToken)).status).toBe(200)
})
