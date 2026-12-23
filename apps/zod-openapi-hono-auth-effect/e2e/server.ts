/**
 * The servers of the E2E (started by the webServer of Playwright).
 *
 * - The app: the output of `vp build` on Miniflare. The D1 is in memory, the secrets are made on
 *   every start and the OAuth secrets are the ones registered at the fake providers.
 * - The fake GitHub / Google: their authorization page is served on another site, and the fetches
 *   of the Worker to their APIs are taken by the outboundService of Miniflare.
 * - The back door of the tests, next to the fake providers (never part of the app): it hands out
 *   the secrets of this run, runs SQL on the D1, and returns what the Worker printed and what it
 *   sent to the providers. The tests use it to do what only the server could otherwise do: sign a
 *   token with a wrong claim, make a nonce of yesterday, let a week pass for a refresh token, read
 *   a warning of the log.
 */
import { createServer } from 'node:http'
import { stripVTControlCharacters } from 'node:util'

import * as z from 'zod'

import { generateEnv, generateKeyPair } from '../scripts/keys.ts'
import { handleAuthorizeRequest, handleProviderRequest, PROVIDERS } from './fake-providers.ts'
import { migrate } from './migrate.ts'
import { APP_PORT, PROVIDER_ORIGIN, PROVIDER_PORT } from './origins.ts'
import { createWorker } from './worker.ts'

const current = await generateEnv()
// A key from before a rotation: its public key is still served so that tokens it signed keep
// working until they expire. It was pasted with its private part (`d`) by mistake, which the
// server must never serve.
const retired = await generateKeyPair()

const secrets = {
  JWT_PRIVATE_KEY: current.JWT_PRIVATE_KEY,
  JWT_PUBLIC_KEYS: JSON.stringify({
    keys: [
      ...z.object({ keys: z.array(z.unknown()) }).parse(JSON.parse(current.JWT_PUBLIC_KEYS)).keys,
      { ...retired.publicJwk, d: retired.privateJwk.d },
    ],
  }),
  DPOP_NONCE_SECRET: current.DPOP_NONCE_SECRET,
  GITHUB_CLIENT_ID: PROVIDERS.github.clientId,
  GITHUB_CLIENT_SECRET: PROVIDERS.github.clientSecret,
  GOOGLE_CLIENT_ID: PROVIDERS.google.clientId,
  GOOGLE_CLIENT_SECRET: PROVIDERS.google.clientSecret,
}

const output: string[] = []
const providerRequests: { url: string; body: string }[] = []

const miniflare = createWorker({
  port: APP_PORT,
  secrets,
  outbound: async (request) => {
    providerRequests.push({ url: request.url, body: await request.clone().text() })
    return handleProviderRequest(request)
  },
  onOutput: (line) => {
    // The runtime colours the objects it prints: the tests read the text without the colours.
    output.push(stripVTControlCharacters(line))
    console.log(line)
  },
})

const db = await miniflare.getD1Database('DB')
await migrate(db)

const SqlRequestSchema = z.object({
  sql: z.string(),
  params: z.array(z.union([z.string(), z.number(), z.null()])).default([]),
})

function readBody(req: AsyncIterable<Uint8Array>) {
  return Array.fromAsync(req).then((chunks) => Buffer.concat(chunks).toString('utf8'))
}

/** The back door of the tests. undefined when the path is not one of it. */
async function handleBackDoorRequest(method: string, url: URL, body: () => Promise<string>) {
  switch (`${method} ${url.pathname}`) {
    case 'GET /e2e/secrets':
      return Response.json({
        privateJwk: JSON.parse(current.JWT_PRIVATE_KEY),
        retiredPrivateJwk: retired.privateJwk,
        dpopNonceSecret: current.DPOP_NONCE_SECRET,
      })
    case 'POST /e2e/sql': {
      const request = SqlRequestSchema.parse(JSON.parse(await body()))
      const result = await db
        .prepare(request.sql)
        .bind(...request.params)
        .all()
      return Response.json({ rows: result.results })
    }
    case 'GET /e2e/output':
      return new Response(output.join('\n'))
    case 'GET /e2e/provider-requests':
      return Response.json({ requests: providerRequests })
    default:
      return undefined
  }
}

// The authorization pages (/github/authorize and /google/authorize) and the back door.
const providerServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', PROVIDER_ORIGIN)
  const provider = (['github', 'google'] as const).find(
    (name) => url.pathname === `/${name}/authorize`,
  )
  const respond = async () =>
    provider
      ? handleAuthorizeRequest(provider, url)
      : ((await handleBackDoorRequest(req.method ?? 'GET', url, () => readBody(req))) ??
        new Response('Not Found', { status: 404 }))
  void respond()
    .catch((error: unknown) => new Response(String(error), { status: 500 }))
    .then(async (response) => {
      res
        .writeHead(response.status, Object.fromEntries(response.headers.entries()))
        .end(await response.text())
    })
})
providerServer.listen(PROVIDER_PORT, '127.0.0.1')

await miniflare.ready

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    providerServer.close()
    void miniflare.dispose().finally(() => process.exit(0))
  })
}
