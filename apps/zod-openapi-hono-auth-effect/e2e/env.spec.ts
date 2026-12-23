/**
 * E2E of the check of the environment at startup. Every case starts the built Worker once more on
 * Miniflare with its own secrets, next to the server the other tests share: a wrong setting must
 * stop the Worker before it serves a request, and must not leak the key into the log.
 */
import { expect, test } from '@playwright/test'
import * as z from 'zod'

import { generateEnv, generateKeyPair } from '../scripts/keys.ts'
import type { WorkerSecrets } from './worker.ts'
import { createWorker } from './worker.ts'

// Every case starts a Worker of its own: they run one after the other, not all at once.
test.describe.configure({ mode: 'default' })

/** Makes a valid environment. */
async function makeEnv() {
  const { privateJwk, publicJwk } = await generateKeyPair()
  return {
    privateJwk,
    publicJwk,
    env: {
      JWT_PRIVATE_KEY: JSON.stringify(privateJwk),
      JWT_PUBLIC_KEYS: JSON.stringify({ keys: [publicJwk] }),
      DPOP_NONCE_SECRET: (await generateEnv()).DPOP_NONCE_SECRET,
      GITHUB_CLIENT_ID: 'github-client-id',
      GITHUB_CLIENT_SECRET: 'github-client-secret',
      GOOGLE_CLIENT_ID: 'google-client-id',
      GOOGLE_CLIENT_SECRET: 'google-client-secret',
    },
  }
}

/**
 * Starts the Worker with `secrets`.
 * @returns The public keys it serves (`jwks`, undefined when it did not start) and everything it
 * printed, with the error of the failed start (`output`)
 */
async function boot(secrets: WorkerSecrets) {
  const lines: string[] = []
  const worker = createWorker({ secrets, onOutput: (line) => lines.push(line) })
  const jwks = await worker.ready.then(
    async (url) => {
      const res = await worker.dispatchFetch(new URL('/api/.well-known/jwks.json', url))
      return z.object({ keys: z.array(z.record(z.string(), z.unknown())) }).parse(await res.json())
    },
    (error: unknown) => {
      lines.push(String(error))
      return undefined
    },
  )
  await worker.dispose().catch(() => undefined)
  return { jwks, output: lines.join('\n') }
}

/** The environment without one variable. */
function without(env: WorkerSecrets, name: string) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key !== name))
}

test('a valid environment starts, and the public key is served', async () => {
  const { env, publicJwk } = await makeEnv()

  const { jwks } = await boot(env)

  expect(jwks).toEqual({ keys: [publicJwk] })
})

for (const name of [
  'JWT_PRIVATE_KEY',
  'JWT_PUBLIC_KEYS',
  'DPOP_NONCE_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
]) {
  test(`a missing or empty ${name} fails at startup and names the variable`, async () => {
    const { env } = await makeEnv()

    const missing = await boot(without(env, name))
    const empty = await boot({ ...env, [name]: '' })

    expect(missing.jwks).toBeUndefined()
    expect(missing.output).toMatch(new RegExp(`Invalid environment: [^]*${name}`))
    expect(empty.jwks).toBeUndefined()
    expect(empty.output).toContain(`Set ${name}`)
  })
}

test('a DPOP_NONCE_SECRET shorter than 256 bits fails at startup without quoting it', async () => {
  const { env } = await makeEnv()
  const short = 'a-secret-that-is-far-too-short'

  const { jwks, output } = await boot({ ...env, DPOP_NONCE_SECRET: short })

  expect(jwks).toBeUndefined()
  expect(output).toContain('Set DPOP_NONCE_SECRET to 256 random bits or more')
  expect(output).not.toContain(short)
})

test('a private key that is not JSON fails at startup without quoting the key', async () => {
  const { env } = await makeEnv()
  const secret = 'nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A'

  const { jwks, output } = await boot({ ...env, JWT_PRIVATE_KEY: `d=${secret}` })

  expect(jwks).toBeUndefined()
  expect(output).toContain('Invalid environment')
  expect(output).toContain('Must be a JSON string')
  expect(output).not.toContain(secret.slice(0, 8))
})

test('a private key of another shape fails at startup without quoting the key', async () => {
  const { env, privateJwk } = await makeEnv()

  const { jwks, output } = await boot({
    ...env,
    JWT_PRIVATE_KEY: JSON.stringify({ ...privateJwk, alg: 'HS256' }),
  })

  expect(jwks).toBeUndefined()
  expect(output).toContain('Invalid environment')
  expect(output).not.toContain(privateJwk.d)
})

test('public keys without the kid of the private key fail at startup', async () => {
  const { env } = await makeEnv()
  const other = await generateKeyPair()

  const { jwks, output } = await boot({
    ...env,
    JWT_PUBLIC_KEYS: JSON.stringify({ keys: [other.publicJwk] }),
  })

  expect(jwks).toBeUndefined()
  expect(output).toContain('the same kid and x')
})

test('a public key with the kid of the private key but of another key fails at startup', async () => {
  const { env, privateJwk } = await makeEnv()
  const other = await generateKeyPair()

  const { jwks, output } = await boot({
    ...env,
    JWT_PUBLIC_KEYS: JSON.stringify({ keys: [{ ...other.publicJwk, kid: privateJwk.kid }] }),
  })

  expect(jwks).toBeUndefined()
  expect(output).toContain('the same kid and x')
})

test('two public keys with one kid fail at startup', async () => {
  const { env, publicJwk } = await makeEnv()
  const other = await generateKeyPair()

  const { jwks, output } = await boot({
    ...env,
    JWT_PUBLIC_KEYS: JSON.stringify({
      keys: [publicJwk, { ...other.publicJwk, kid: publicJwk.kid }],
    }),
  })

  expect(jwks).toBeUndefined()
  expect(output).toContain('its own kid')
})

test('while keys are rotated, the old public key stays next to the new one', async () => {
  const { env, publicJwk } = await makeEnv()
  const old = await generateKeyPair()

  const { jwks } = await boot({
    ...env,
    JWT_PUBLIC_KEYS: JSON.stringify({ keys: [old.publicJwk, publicJwk] }),
  })

  expect(jwks?.keys.map((key) => key['kid'])).toEqual([old.publicJwk.kid, publicJwk.kid])
})
