/**
 * E2E of DPoP (RFC 9449): what the server asks of the proof of a request, and how it ties a token
 * to the key of the client. It calls the API of the built Worker like a client that is not a
 * browser, so that every part of a proof can be bent.
 *
 * Most cases read the user (GET /api/me) with a valid access token: only the proof is wrong, so
 * what the server refuses is the proof (`invalid_dpop_proof`).
 */
import { Buffer } from 'node:buffer'
import { createHmac, randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'
import * as z from 'zod'

import { generateKeyPair } from '../scripts/keys.ts'
import type { Client, RequestOptions } from './api.ts'
import {
  getMe,
  makeNonce,
  newAccount,
  newClient,
  ProblemSchema,
  refresh,
  refreshCookie,
  request,
  secrets,
  signEdDsa,
  signup,
} from './api.ts'
import type { ProofOptions } from './dpop.ts'
import { createProof, decodeJson, encodeJson, generateDpopKey, hashAccessToken } from './dpop.ts'
import { APP_ORIGIN } from './origins.ts'

const INVALID_PROOF = 'DPoP error="invalid_dpop_proof", algs="ES256"'
const USE_NONCE = 'DPoP error="use_dpop_nonce", algs="ES256"'
const INVALID_TOKEN = 'DPoP error="invalid_token", algs="ES256"'

const ME_URL = `${APP_ORIGIN}/api/me`

/** The claims a client signs into a proof that reads the user. */
function claimsOf(client: Client, accessToken: string) {
  return {
    jti: randomUUID(),
    htm: 'GET',
    htu: ME_URL,
    iat: Math.floor(Date.now() / 1000),
    ath: hashAccessToken(accessToken),
    nonce: client.nonce,
  }
}

test('an access token passes next to a proof made for the request, and the response hands out the next nonce', async () => {
  const { accessToken, client } = await signup()

  const res = await getMe(client, accessToken)

  expect(res.status).toBe(200)
  expect(res.headers.get('DPoP-Nonce')).toMatch(/^\d+\.[\w-]{43}$/)
})

test('an access token alone, without a proof, is refused', async () => {
  const { accessToken } = await signup()

  const res = await getMe(undefined, accessToken)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  expect(ProblemSchema.parse(await res.json())).toMatchObject({
    type: '/problems/unauthorized',
    status: 401,
    instance: '/api/me',
  })
})

test('a DPoP header that is not a JWT is refused', async () => {
  const { accessToken } = await signup()

  const res = await request('GET', '/api/me', { accessToken, proof: 'not-a-jwt' })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

test('two proofs in one request are refused, even when each of them is valid', async () => {
  const { accessToken, client } = await signup()
  const options = { method: 'GET', url: ME_URL, nonce: client.nonce, accessToken }

  // What the server reads when the `DPoP` header is sent twice.
  const proof = `${await createProof(client.key, options)}, ${await createProof(client.key, options)}`
  const res = await request('GET', '/api/me', { accessToken, proof })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

const badProofs: readonly {
  readonly name: string
  readonly proofOptions: (client: Client) => Partial<ProofOptions>
}[] = [
  { name: 'the typ of an ordinary JWT', proofOptions: () => ({ header: { typ: 'JWT' } }) },
  { name: 'the typ of an access token', proofOptions: () => ({ header: { typ: 'at+jwt' } }) },
  { name: 'no typ', proofOptions: () => ({ header: { typ: undefined } }) },
  { name: 'another alg in the header', proofOptions: () => ({ header: { alg: 'ES384' } }) },
  { name: 'no public key (jwk)', proofOptions: () => ({ header: { jwk: undefined } }) },
  {
    name: 'the private key next to the public key (jwk.d)',
    proofOptions: (client) => ({ header: { jwk: { ...client.key.jwk, d: client.key.d } } }),
  },
  {
    name: 'a public key that is not a point of the curve',
    proofOptions: (client) => ({
      header: { jwk: { ...client.key.jwk, x: client.key.jwk.y, y: client.key.jwk.x } },
    }),
  },
  { name: 'no jti', proofOptions: () => ({ claims: { jti: undefined } }) },
  { name: 'a jti too short to be unique', proofOptions: () => ({ claims: { jti: 'abc' } }) },
  { name: 'no htm', proofOptions: () => ({ claims: { htm: undefined } }) },
  { name: 'no htu', proofOptions: () => ({ claims: { htu: undefined } }) },
  { name: 'no iat', proofOptions: () => ({ claims: { iat: undefined } }) },
  { name: 'an iat that is not a number', proofOptions: () => ({ claims: { iat: 'now' } }) },
  { name: 'another method (htm)', proofOptions: () => ({ claims: { htm: 'DELETE' } }) },
  {
    name: 'another path (htu)',
    proofOptions: () => ({ claims: { htu: `${APP_ORIGIN}/api/session/refresh` } }),
  },
  {
    name: 'another origin (htu)',
    proofOptions: () => ({ claims: { htu: 'https://evil.example/api/me' } }),
  },
  { name: 'an htu that is not a URL', proofOptions: () => ({ claims: { htu: '/api/me' } }) },
  // Next to an access token, the proof must be made for that very token.
  { name: 'no hash of the access token (ath)', proofOptions: () => ({ accessToken: undefined }) },
  {
    name: 'the hash of another access token (ath)',
    proofOptions: () => ({ claims: { ath: hashAccessToken('another-token') } }),
  },
]

for (const { name, proofOptions } of badProofs) {
  test(`a proof with ${name} is refused`, async () => {
    const { accessToken, client } = await signup()

    const res = await request('GET', '/api/me', {
      client,
      accessToken,
      proofOptions: proofOptions(client),
    })

    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
  })
}

test('a proof signed by another key than the one in its header is refused', async () => {
  const { accessToken, client } = await signup()
  const other = await generateDpopKey()

  const res = await request('GET', '/api/me', {
    client,
    accessToken,
    proofOptions: { signWith: other.privateKey },
  })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

test('a proof whose claims were rewritten after it was signed is refused', async () => {
  const { accessToken, client } = await signup()
  // A proof made for another request, rewritten to fit this one.
  const [header, payload, signature] = (
    await createProof(client.key, {
      method: 'DELETE',
      url: ME_URL,
      nonce: client.nonce,
      accessToken,
    })
  ).split('.')
  const claims = z.record(z.string(), z.unknown()).parse(decodeJson(payload))
  const rewritten = `${header}.${encodeJson({ ...claims, htm: 'GET' })}.${signature}`

  const res = await request('GET', '/api/me', { accessToken, proof: rewritten })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

test('an unsigned proof (alg: none) is refused', async () => {
  const { accessToken, client } = await signup()

  const proof = `${encodeJson({ typ: 'dpop+jwt', alg: 'none', jwk: client.key.jwk })}.${encodeJson(claimsOf(client, accessToken))}.`
  const res = await request('GET', '/api/me', { accessToken, proof })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

test('a proof signed with a shared secret (HS256) is refused: the key must be asymmetric', async () => {
  const { accessToken, client } = await signup()
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32)))

  const signingInput = `${encodeJson({
    typ: 'dpop+jwt',
    alg: 'HS256',
    jwk: { kty: 'oct', k: secret.toString('base64url') },
  })}.${encodeJson(claimsOf(client, accessToken))}`
  const proof = `${signingInput}.${createHmac('sha256', secret).update(signingInput).digest('base64url')}`
  const res = await request('GET', '/api/me', { accessToken, proof })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

test('a proof signed with another algorithm than ES256 (EdDSA) is refused, even when its signature is right', async () => {
  const { accessToken, client } = await signup()
  const { privateJwk, publicJwk } = await generateKeyPair()

  const proof = await signEdDsa(
    privateJwk,
    {
      typ: 'dpop+jwt',
      alg: 'EdDSA',
      jwk: { kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x },
    },
    claimsOf(client, accessToken),
  )
  const res = await request('GET', '/api/me', { accessToken, proof })

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
})

test('the query of the URL is not part of what a proof is made for', async () => {
  const { accessToken, client } = await signup()

  const res = await request('GET', '/api/me?from=test', { client, accessToken })

  expect(res.status).toBe(200)
})

test('an access token stolen without the key is useless: a proof of another key is refused', async () => {
  const { accessToken } = await signup()
  const thief = await newClient()

  const res = await getMe(thief, accessToken)

  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_TOKEN)
})

test('a proof works once: the same proof again is refused', async () => {
  const { accessToken, client } = await signup()
  const proof = await createProof(client.key, {
    method: 'GET',
    url: ME_URL,
    nonce: client.nonce,
    accessToken,
  })

  const first = await request('GET', '/api/me', { accessToken, proof })
  const replayed = await request('GET', '/api/me', { accessToken, proof })

  expect(first.status).toBe(200)
  expect(replayed.status).toBe(401)
  expect(replayed.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
  expect(ProblemSchema.parse(await replayed.json()).detail).toBe('The DPoP proof was already used.')
})

test('the same proof twice at the same time passes once', async () => {
  const { accessToken, client } = await signup()
  const proof = await createProof(client.key, {
    method: 'GET',
    url: ME_URL,
    nonce: client.nonce,
    accessToken,
  })

  const results = await Promise.all([
    request('GET', '/api/me', { accessToken, proof }),
    request('GET', '/api/me', { accessToken, proof }),
  ])

  expect(results.map((res) => res.status).toSorted((a, b) => a - b)).toEqual([200, 401])
})

test('a jti is remembered per key: two clients may pick the same one', async () => {
  const first = await signup()
  const second = await signup()
  const claims = { jti: randomUUID() }

  const results = await Promise.all(
    [first, second].map(({ accessToken, client }) =>
      request('GET', '/api/me', { client, accessToken, proofOptions: { claims } }),
    ),
  )

  expect(results.map((res) => res.status)).toEqual([200, 200])
})

test('a proof without a nonce is answered with a fresh nonce, and passes once it is signed again with it', async () => {
  const { accessToken, client } = await signup()

  const first = await request('GET', '/api/me', {
    client,
    accessToken,
    proofOptions: { nonce: undefined },
  })

  expect(first.status).toBe(401)
  expect(first.headers.get('WWW-Authenticate')).toBe(USE_NONCE)
  expect(first.headers.get('Content-Type')).toContain('application/problem+json')
  const nonce = first.headers.get('DPoP-Nonce') ?? ''
  expect(nonce).toMatch(/^\d+\.[\w-]{43}$/)
  expect((await getMe({ key: client.key, nonce }, accessToken)).status).toBe(200)
})

test('a nonce the server did not issue is refused', async () => {
  const { accessToken, client } = await signup()
  const seconds = Math.floor(Date.now() / 1000)

  for (const nonce of [
    'made-up',
    `${seconds}.${'A'.repeat(43)}`,
    makeNonce('the-secret-of-another-server', new Date()),
    // The time of a real nonce, moved: the signature no longer fits.
    client.nonce.replace(/^\d+/, String(seconds + 30)),
  ]) {
    const res = await getMe({ key: client.key, nonce }, accessToken)

    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(USE_NONCE)
  }
})

test('a nonce is good for a minute, then the server asks for a new one', async () => {
  const { accessToken, client } = await signup()
  const { dpopNonceSecret } = await secrets()

  const recent = makeNonce(dpopNonceSecret, new Date(Date.now() - 45_000))
  const old = makeNonce(dpopNonceSecret, new Date(Date.now() - 61_000))

  expect((await getMe({ key: client.key, nonce: recent }, accessToken)).status).toBe(200)
  const res = await getMe({ key: client.key, nonce: old }, accessToken)
  expect(res.status).toBe(401)
  expect(res.headers.get('WWW-Authenticate')).toBe(USE_NONCE)
  const next = res.headers.get('DPoP-Nonce') ?? ''
  expect((await getMe({ key: client.key, nonce: next }, accessToken)).status).toBe(200)
})

test('the clock of the client is not trusted: the nonce, not iat, tells how old a proof is', async () => {
  const { accessToken, client } = await signup()

  for (const iat of [0, 4102444800]) {
    const res = await request('GET', '/api/me', {
      client,
      accessToken,
      proofOptions: { claims: { iat } },
    })

    expect(res.status).toBe(200)
  }
})

const endpoints: readonly {
  readonly name: string
  readonly send: (
    options: RequestOptions,
    login: { readonly cookie: string; readonly accessToken: string },
  ) => Promise<Response>
}[] = [
  {
    name: 'the sign-up',
    send: (options) => request('POST', '/api/users', { ...options, json: newAccount() }),
  },
  {
    name: 'the login',
    send: (options) => request('POST', '/api/session', { ...options, json: newAccount() }),
  },
  {
    name: 'the refresh',
    send: (options, { cookie }) => request('POST', '/api/session/refresh', { ...options, cookie }),
  },
  {
    name: 'the start of a GitHub login',
    send: (options) => request('POST', '/api/oauth/github', options),
  },
  {
    name: 'the start of a Google login',
    send: (options) => request('POST', '/api/oauth/google', options),
  },
  {
    name: 'reading the user',
    send: (options, { accessToken }) => request('GET', '/api/me', { ...options, accessToken }),
  },
  {
    name: 'leaving',
    send: (options, { accessToken }) => request('DELETE', '/api/me', { ...options, accessToken }),
  },
]

for (const { name, send } of endpoints) {
  test(`${name} refuses a request without a proof, and asks for a nonce when the proof has none`, async () => {
    const { accessToken, client, cookie } = await signup()

    const withoutProof = await send({}, { accessToken, cookie })
    const withoutNonce = await send(
      { client, proofOptions: { nonce: undefined } },
      { accessToken, cookie },
    )

    expect(withoutProof.status).toBe(401)
    expect(withoutProof.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
    expect(withoutNonce.status).toBe(401)
    expect(withoutNonce.headers.get('WWW-Authenticate')).toBe(USE_NONCE)
    expect(withoutNonce.headers.get('DPoP-Nonce')).toMatch(/^\d+\.[\w-]{43}$/)
    // Nothing was issued, and nothing of the login was touched.
    expect(withoutProof.headers.getSetCookie()).toEqual([])
    expect(withoutNonce.headers.getSetCookie()).toEqual([])
    expect((await getMe(client, accessToken)).status).toBe(200)
    expect(refreshCookie(await refresh(client, cookie))).toBeDefined()
  })

  test(`${name} refuses a proof made for another endpoint`, async () => {
    const { accessToken, client, cookie } = await signup()

    const res = await send(
      { client, proofOptions: { url: `${APP_ORIGIN}/api/.well-known/jwks.json` } },
      { accessToken, cookie },
    )

    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(INVALID_PROOF)
    expect(res.headers.getSetCookie()).toEqual([])
  })
}
