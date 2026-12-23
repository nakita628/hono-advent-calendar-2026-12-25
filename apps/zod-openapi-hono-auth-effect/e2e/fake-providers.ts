/**
 * Fake GitHub / Google of the E2E. Like the real ones, they are another site than the app.
 *
 * - The authorization page (handleAuthorizeRequest) is opened by the browser. It approves at once
 *   as the user the test put in `e2e_user` and sends the browser back to the callback.
 * - The APIs (handleProviderRequest) are called by the Worker: its fetches to the outside are
 *   taken by the outboundService of Miniflare.
 *
 * What a real provider remembers from the authorization request (the user, the PKCE challenge and
 * redirect_uri) is put into the authorization code instead. The token endpoint checks it like a
 * real one and returns the code as the access token, which /user and so on read back as the
 * profile. Nothing is stored, so the tests run in parallel.
 *
 * A test can also ask for an account whose email address is not verified, or for a provider that
 * fails at one step (`fail`). The failures answer like the real providers do.
 */
import { Buffer } from 'node:buffer'

import * as z from 'zod'

import { APP_ORIGIN } from './origins.ts'

/** What is registered at each provider: the client and its callback URL. */
export const PROVIDERS = {
  github: {
    clientId: 'e2e-github-client-id',
    clientSecret: 'e2e-github-client-secret',
    redirectUri: `${APP_ORIGIN}/api/oauth/github/callback`,
  },
  google: {
    clientId: 'e2e-google-client-id',
    clientSecret: 'e2e-google-client-secret',
    redirectUri: `${APP_ORIGIN}/api/oauth/google/callback`,
  },
} as const

export type Provider = keyof typeof PROVIDERS

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  /** false: the provider has not verified the email address. */
  emailVerified: z.boolean().default(true),
  /** The step at which the provider fails: the token exchange, the profile or the email list. */
  fail: z.enum(['token', 'user', 'emails']).optional(),
})

export type User = z.input<typeof UserSchema>

const GrantSchema = UserSchema.extend({ challenge: z.string(), redirectUri: z.string() })

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function decode(value: string): unknown {
  return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
}

/** Makes the `e2e_user` a test adds to the authorization URL: the user who approves. */
export function encodeUser(user: User) {
  return encode(user)
}

const AuthorizeQuerySchema = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  state: z.string(),
  code_challenge: z.string().min(1),
  code_challenge_method: z.literal('S256'),
  // Empty when the user denies.
  e2e_user: z.string(),
})

/**
 * Decides like the authorization page of a provider: returns the callback URL the browser is sent
 * back to, with `state` as it came and either a `code` (the user of `e2e_user` approved) or
 * `error=access_denied` (no user: denied).
 * @param url - The authorization URL the app made, with `e2e_user` added by the test
 * @returns The callback URL, or undefined when the authorization request is not acceptable (an
 * unknown client, a callback URL that is not registered, no S256 challenge)
 */
export function authorize(provider: Provider, url: URL) {
  const query = AuthorizeQuerySchema.safeParse(Object.fromEntries(url.searchParams))
  const registered = PROVIDERS[provider]
  if (
    !query.success ||
    query.data.client_id !== registered.clientId ||
    query.data.redirect_uri !== registered.redirectUri
  ) {
    return undefined
  }
  const callback = new URL(query.data.redirect_uri)
  callback.searchParams.set('state', query.data.state)
  if (query.data.e2e_user) {
    const grant = {
      ...UserSchema.parse(decode(query.data.e2e_user)),
      challenge: query.data.code_challenge,
      redirectUri: query.data.redirect_uri,
    }
    callback.searchParams.set('code', encode(grant))
  } else {
    callback.searchParams.set('error', 'access_denied')
  }
  return callback
}

/**
 * The authorization page. A real one asks the user; this one answers at once and sends the browser
 * back to the callback with a script, so that the navigation starts from this site (cross-site)
 * like the one that follows a click on "Authorize".
 */
export function handleAuthorizeRequest(provider: Provider, url: URL): Response {
  const callback = authorize(provider, url)
  if (!callback) {
    return new Response('E2E: invalid authorization request', { status: 400 })
  }
  return new Response(
    `<!doctype html><title>Fake ${provider}</title><script>location.replace(${JSON.stringify(callback.href)})</script>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}

const TokenRequestSchema = z.object({
  client_id: z.string(),
  client_secret: z.string(),
  code: z.string(),
  code_verifier: z.string(),
  redirect_uri: z.string(),
})

/** Exchanges the code like a real token endpoint: the client, redirect_uri and PKCE must match. */
async function exchange(provider: Provider, input: unknown) {
  const request = TokenRequestSchema.parse(input)
  const grant = GrantSchema.parse(decode(request.code))
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(request.code_verifier),
  )
  const isValid =
    grant.fail !== 'token' &&
    request.client_id === PROVIDERS[provider].clientId &&
    request.client_secret === PROVIDERS[provider].clientSecret &&
    request.redirect_uri === grant.redirectUri &&
    Buffer.from(digest).toString('base64url') === grant.challenge
  // `e2e_user` lets a test find the log of its own failure among the ones of the other tests.
  return isValid
    ? { access_token: request.code }
    : {
        error: provider === 'github' ? 'bad_verification_code' : 'invalid_grant',
        e2e_user: grant.id,
      }
}

/** The APIs the Worker calls. */
export async function handleProviderRequest(request: Request): Promise<Response> {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '') ?? ''

  switch (request.url) {
    case 'https://github.com/login/oauth/access_token':
      // GitHub answers a failed exchange with 200 + { error }.
      return Response.json(await exchange('github', await request.json()))
    case 'https://api.github.com/user': {
      const grant = GrantSchema.parse(decode(token))
      if (grant.fail === 'user') {
        return Response.json({ message: 'Bad credentials', e2e_user: grant.id }, { status: 401 })
      }
      return Response.json({ id: Number(grant.id), login: 'octocat', name: grant.name })
    }
    case 'https://api.github.com/user/emails': {
      const grant = GrantSchema.parse(decode(token))
      if (grant.fail === 'emails') {
        // What a GitHub App without the "Email addresses" permission gets.
        return Response.json(
          { message: 'Resource not accessible by integration', e2e_user: grant.id },
          { status: 403 },
        )
      }
      return Response.json([{ email: grant.email, primary: true, verified: grant.emailVerified }])
    }
    case 'https://oauth2.googleapis.com/token': {
      const form = Object.fromEntries(new URLSearchParams(await request.text()))
      const body = await exchange('google', form)
      return Response.json(body, { status: 'error' in body ? 400 : 200 })
    }
    case 'https://openidconnect.googleapis.com/v1/userinfo': {
      const grant = GrantSchema.parse(decode(token))
      if (grant.fail === 'user') {
        return Response.json({ error: 'invalid_token', e2e_user: grant.id }, { status: 401 })
      }
      return Response.json({
        sub: grant.id,
        name: grant.name,
        email: grant.email,
        email_verified: grant.emailVerified,
      })
    }
    default:
      return Response.json(
        { error: `E2E: unexpected request to the outside ${request.url}` },
        { status: 502 },
      )
  }
}
