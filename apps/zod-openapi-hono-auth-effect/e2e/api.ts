/**
 * Small tools that call the API of the running app in the E2E, and the back door of e2e/server.ts.
 *
 * The requests are sent with the fetch of Node, not with the one of Playwright: it keeps no cookie
 * and adds no header by itself, so a test sends exactly the cookie, the token and the proof it
 * means to, like a client that is not a browser (an attacker included).
 */
import { Buffer } from 'node:buffer'
import { createHash, createHmac, randomInt } from 'node:crypto'

import * as z from 'zod'

import type { DpopKey, ProofOptions } from './dpop.ts'
import { createProof, decodeJson, encodeJson, generateDpopKey } from './dpop.ts'
import { APP_ORIGIN, PROVIDER_ORIGIN } from './origins.ts'

export const PASSWORD = 'correct-horse-battery'

/** Makes a sign-up input that does not collide with the other tests. */
export function newAccount() {
  // GitHub user IDs are numbers: the ID stays an integer that a number holds exactly.
  const id = String(randomInt(1, 2 ** 48 - 1))
  return { id, name: `User ${id}`, email: `user-${id}@example.com`, password: PASSWORD }
}

/** One client: its DPoP key and the nonce the server handed out to it. */
export type Client = { readonly key: DpopKey; readonly nonce: string }

export type RequestOptions = {
  /** Signs the proof of the request. Omitted: no `DPoP` header, unless `proof` is given. */
  readonly client?: Client | undefined
  /** The `DPoP` header as it is, instead of a proof signed by `client`. */
  readonly proof?: string | undefined
  /** Changes the proof `client` signs. */
  readonly proofOptions?: Partial<ProofOptions> | undefined
  /** Sent as `Authorization: DPoP <token>`, and hashed into the proof (`ath`). */
  readonly accessToken?: string | undefined
  /** The `Cookie` header (`name=value`, joined by `; `). */
  readonly cookie?: string | undefined
  readonly json?: unknown
  /** More headers. They win over the ones made here. */
  readonly headers?: Readonly<Record<string, string>> | undefined
}

/**
 * Sends a request to the app. It carries the `Origin` of the app like a request of its own pages
 * (the CSRF check wants it), and redirects are returned, not followed.
 */
export async function request(method: string, path: string, options: RequestOptions = {}) {
  const url = `${APP_ORIGIN}${path}`
  const proof =
    options.proof ??
    (options.client
      ? await createProof(options.client.key, {
          method,
          url,
          nonce: options.client.nonce,
          accessToken: options.accessToken,
          ...options.proofOptions,
        })
      : undefined)
  return fetch(url, {
    method,
    redirect: 'manual',
    headers: {
      Origin: APP_ORIGIN,
      ...(options.json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(options.accessToken === undefined
        ? {}
        : { Authorization: `DPoP ${options.accessToken}` }),
      ...(proof === undefined ? {} : { DPoP: proof }),
      ...(options.cookie === undefined ? {} : { Cookie: options.cookie }),
      ...options.headers,
    },
    ...(options.json === undefined ? {} : { body: JSON.stringify(options.json) }),
  })
}

/**
 * Asks the server for a nonce the way a client gets its first one: a proof without a nonce is
 * answered 401 `use_dpop_nonce` with a fresh one in `DPoP-Nonce`.
 */
export async function fetchNonce() {
  const key = await generateDpopKey()
  const res = await request('POST', '/api/oauth/github', {
    proof: await createProof(key, { method: 'POST', url: `${APP_ORIGIN}/api/oauth/github` }),
  })
  const nonce = res.headers.get('DPoP-Nonce')
  if (res.status !== 401 || nonce === null) {
    throw new Error(`Expected 401 with a DPoP-Nonce, got ${res.status}`)
  }
  return nonce
}

/** Makes a client with a new key and a fresh nonce (good for a minute). */
export async function newClient(): Promise<Client> {
  return { key: await generateDpopKey(), nonce: await fetchNonce() }
}

/** Takes `name=value` of a cookie out of Set-Cookie. undefined when it was not set to a value. */
export function cookieOf(res: Response, name: string) {
  return res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`) && !cookie.startsWith(`${name}=;`))
    ?.split(';')[0]
}

/** Takes `__Host-refresh_token=...` out of Set-Cookie. undefined when none was issued. */
export function refreshCookie(res: Response) {
  return cookieOf(res, '__Host-refresh_token')
}

/** The whole Set-Cookie line of a cookie, with its attributes. */
export function setCookieOf(res: Response, name: string) {
  return res.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`))
}

const TokenSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal('DPoP'),
  expiresIn: z.number(),
})

/** Takes the access token out of a response body. */
export async function accessTokenOf(res: Response) {
  return TokenSchema.parse(await res.json()).accessToken
}

const UserSchema = z.object({ id: z.string(), name: z.string(), email: z.string() })

/** Takes the user out of the response of `GET /api/me`. */
export async function userOf(res: Response) {
  return UserSchema.parse(await res.json())
}

export const ProblemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number(),
  detail: z.string(),
  instance: z.string(),
})

/** Signs up as a new client and returns the account, the client and its tokens. */
export async function signup() {
  const client = await newClient()
  const account = newAccount()
  const res = await request('POST', '/api/users', {
    client,
    json: { name: account.name, email: account.email, password: account.password },
  })
  if (res.status !== 201) throw new Error(`Sign-up failed: ${res.status} ${await res.text()}`)
  return {
    account,
    client,
    cookie: refreshCookie(res) ?? '',
    accessToken: await accessTokenOf(res),
  }
}

/** Logs in with an email address and a password. */
export function login(client: Client | undefined, account: { email: string; password: string }) {
  return request('POST', '/api/session', {
    client,
    json: { email: account.email, password: account.password },
  })
}

/** Refreshes the tokens with the refresh token cookie. */
export function refresh(client: Client | undefined, cookie: string | undefined) {
  return request('POST', '/api/session/refresh', { client, cookie })
}

/** Logs out. No proof: the cookie is all a logout needs. */
export function logout(cookie: string | undefined) {
  return request('DELETE', '/api/session', { cookie })
}

/** Reads /api/me with an access token. */
export function getMe(client: Client | undefined, accessToken: string | undefined) {
  return request('GET', '/api/me', { client, accessToken })
}

/** Leaves with an access token. */
export function leave(client: Client | undefined, accessToken: string | undefined) {
  return request('DELETE', '/api/me', { client, accessToken })
}

const PrivateJwkSchema = z.object({
  kty: z.literal('OKP'),
  crv: z.literal('Ed25519'),
  x: z.string(),
  d: z.string(),
  kid: z.string(),
  alg: z.literal('EdDSA'),
})

const SecretsSchema = z.object({
  privateJwk: PrivateJwkSchema,
  retiredPrivateJwk: PrivateJwkSchema,
  dpopNonceSecret: z.string(),
})

/** The secrets of this run of the server (from the back door). */
export async function secrets() {
  const res = await fetch(`${PROVIDER_ORIGIN}/e2e/secrets`)
  return SecretsSchema.parse(await res.json())
}

/** Runs SQL on the D1 of the server (through the back door) and returns the rows. */
export async function sql(statement: string, params: readonly (string | number | null)[] = []) {
  const res = await fetch(`${PROVIDER_ORIGIN}/e2e/sql`, {
    method: 'POST',
    body: JSON.stringify({ sql: statement, params }),
  })
  if (!res.ok) throw new Error(`SQL failed: ${await res.text()}`)
  return z.object({ rows: z.array(z.record(z.string(), z.unknown())) }).parse(await res.json()).rows
}

const TimestampsSchema = z.object({ id: z.string(), expiresAt: z.string(), createdAt: z.string() })

/** The value of a `name=value` cookie. */
function valueOf(cookie: string) {
  return cookie.slice(cookie.indexOf('=') + 1)
}

/** The row of a refresh token, found like the server finds it: by the SHA-256 hash of the token. */
export async function refreshTokenRow(cookie: string) {
  const [row] = await sql(
    `SELECT user_refresh_token.id AS id, user_refresh_token.familyId AS familyId,
            user_refresh_token.expiresAt AS expiresAt, user_refresh_token.createdAt AS createdAt,
            user_refresh_token_family.expiresAt AS familyExpiresAt,
            user_refresh_token_family.dpopJkt AS dpopJkt
     FROM user_refresh_token
     INNER JOIN user_refresh_token_family ON user_refresh_token_family.id = user_refresh_token.familyId
     WHERE user_refresh_token.tokenHash = ?`,
    [createHash('sha256').update(valueOf(cookie)).digest('hex')],
  )
  return z
    .object({
      id: z.string(),
      familyId: z.string(),
      expiresAt: z.coerce.date(),
      createdAt: z.coerce.date(),
      familyExpiresAt: z.coerce.date(),
      dpopJkt: z.string(),
    })
    .optional()
    .parse(row)
}

/**
 * Lets time pass for one login. The clock of the server cannot be moved, so the login is moved
 * instead: every timestamp of its refresh tokens and of their family goes `ms` into the past, which
 * is the same to the server as `ms` going by.
 */
export async function elapse(cookie: string, ms: number) {
  const token = await refreshTokenRow(cookie)
  if (!token) throw new Error('The refresh token is not in the DB')
  // The format the server writes: ISO 8601 with a numeric offset.
  const earlier = (value: string) =>
    new Date(new Date(value).getTime() - ms).toISOString().replace('Z', '+00:00')
  for (const [table, column] of [
    ['user_refresh_token_family', 'id'],
    ['user_refresh_token', 'familyId'],
  ] as const) {
    const rows = await sql(`SELECT id, expiresAt, createdAt FROM ${table} WHERE ${column} = ?`, [
      token.familyId,
    ])
    for (const row of z.array(TimestampsSchema).parse(rows)) {
      await sql(`UPDATE ${table} SET expiresAt = ?, createdAt = ? WHERE id = ?`, [
        earlier(row.expiresAt),
        earlier(row.createdAt),
        row.id,
      ])
    }
  }
}

/** What the Worker printed so far (through the back door). */
export async function output() {
  const res = await fetch(`${PROVIDER_ORIGIN}/e2e/output`)
  return res.text()
}

/** The requests the Worker sent to GitHub / Google so far (through the back door). */
export async function providerRequests() {
  const res = await fetch(`${PROVIDER_ORIGIN}/e2e/provider-requests`)
  return z
    .object({ requests: z.array(z.object({ url: z.string(), body: z.string() })) })
    .parse(await res.json()).requests
}

/**
 * Signs a JWT with EdDSA the way the server signs an access token, so that a test can check how
 * the server takes a token whose signature is right and whose header or claims are not.
 */
export async function signEdDsa(
  privateJwk: z.infer<typeof PrivateJwkSchema>,
  header: unknown,
  payload: unknown,
) {
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: privateJwk.kty, crv: privateJwk.crv, x: privateJwk.x, d: privateJwk.d },
    'Ed25519',
    false,
    ['sign'],
  )
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`
  const signature = await crypto.subtle.sign('Ed25519', key, Buffer.from(signingInput))
  return `${signingInput}.${Buffer.from(signature).toString('base64url')}`
}

/**
 * Signs an access token with the private key of the server, with any header and claims.
 * Only the server can sign with the right key, so the tests borrow it through the back door.
 */
export async function signAsServer(header: Record<string, unknown>, payload: unknown) {
  const { privateJwk } = await secrets()
  return signEdDsa(
    privateJwk,
    { alg: 'EdDSA', typ: 'at+jwt', kid: privateJwk.kid, ...header },
    payload,
  )
}

/** Makes a nonce the way the server does: the time in seconds and its HMAC-SHA256. */
export function makeNonce(secret: string, issuedAt: Date) {
  const seconds = String(Math.floor(issuedAt.getTime() / 1000))
  return `${seconds}.${createHmac('sha256', secret).update(seconds).digest('base64url')}`
}

/** The header and the payload of a JWT, decoded without any check. */
export function decodeJwt(token: string) {
  const [header, payload] = token.split('.')
  return {
    header: z.record(z.string(), z.unknown()).parse(decodeJson(header)),
    payload: z.record(z.string(), z.unknown()).parse(decodeJson(payload)),
  }
}
