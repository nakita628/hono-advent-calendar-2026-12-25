import { exportJWK, generateKeyPair, generateSecret } from 'jose'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

// 署名鍵を 2 組。current は下の `valid` の鍵、other は別の鍵（公開鍵だけを使う）。
const currentPair = await generateKeyPair('EdDSA', { extractable: true })
const currentKey = await exportJWK(currentPair.privateKey)
const current = {
  privateJwk: {
    kty: 'OKP',
    crv: 'Ed25519',
    x: currentKey.x ?? '',
    kid: 'current',
    alg: 'EdDSA',
    d: currentKey.d ?? '',
  },
  publicJwk: {
    kty: 'OKP',
    crv: 'Ed25519',
    x: currentKey.x ?? '',
    kid: 'current',
    alg: 'EdDSA',
    use: 'sig',
  },
}
const otherPair = await generateKeyPair('EdDSA')
const otherKey = await exportJWK(otherPair.publicKey)
const other = {
  publicJwk: {
    kty: 'OKP',
    crv: 'Ed25519',
    x: otherKey.x ?? '',
    kid: 'other',
    alg: 'EdDSA',
    use: 'sig',
  },
}
const totpKey = await exportJWK(await generateSecret('A256GCM', { extractable: true }))
const totpEncryptionKey = totpKey.k ?? ''

/** 検証を通る環境変数。各テストはこのうち 1 か所を壊す。 */
const valid = {
  JWT_PRIVATE_KEY: JSON.stringify(current.privateJwk),
  JWT_PUBLIC_KEYS: JSON.stringify({ keys: [current.publicJwk] }),
  GITHUB_CLIENT_ID: 'github-client-id',
  GITHUB_CLIENT_SECRET: 'github-client-secret',
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  RESEND_API_KEY: 're_123456789',
  RESEND_BASE_URL: 'https://api.resend.com',
  MAIL_FROM: 'zod-openapi-hono-auth <auth@example.com>',
  TOTP_ENCRYPTION_KEY: totpEncryptionKey,
}

/** src/data/env.ts を読み込み直す。指定した環境変数で Worker が起動するのと同じ。 */
async function loadEnv(environment: Readonly<Record<string, unknown>>) {
  vi.doMock('cloudflare:workers', () => ({ env: environment }))
  const module = await import('./env')
  return module.env
}

/** 起動が失敗したときのメッセージ。 */
async function readStartupFailure(environment: Readonly<Record<string, unknown>>) {
  const error = await loadEnv(environment).then(
    () => undefined,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(Error)
  return error instanceof Error ? error.message : ''
}

beforeEach(() => {
  vi.resetModules()
})

describe('env', () => {
  test('正しい環境変数なら起動する: 鍵はパースし、ほかの値はそのまま持つ', async () => {
    await expect(loadEnv(valid)).resolves.toStrictEqual({
      JWT_PRIVATE_KEY: current.privateJwk,
      JWT_PUBLIC_KEYS: { keys: [current.publicJwk] },
      GITHUB_CLIENT_ID: 'github-client-id',
      GITHUB_CLIENT_SECRET: 'github-client-secret',
      GOOGLE_CLIENT_ID: 'google-client-id',
      GOOGLE_CLIENT_SECRET: 'google-client-secret',
      RESEND_API_KEY: 're_123456789',
      RESEND_BASE_URL: 'https://api.resend.com',
      MAIL_FROM: 'zod-openapi-hono-auth <auth@example.com>',
      TOTP_ENCRYPTION_KEY: totpEncryptionKey,
    })
  })

  test('鍵を入れ替えている間は、古い公開鍵を新しい鍵と並べて持てる', async () => {
    const env = await loadEnv({
      ...valid,
      JWT_PUBLIC_KEYS: JSON.stringify({ keys: [other.publicJwk, current.publicJwk] }),
    })
    expect(env.JWT_PUBLIC_KEYS.keys).toStrictEqual([other.publicJwk, current.publicJwk])
  })

  describe.each([
    ['JWT_PRIVATE_KEY', 'JWT_PRIVATE_KEY を設定してください（`pnpm keygen` で作成）'],
    ['JWT_PUBLIC_KEYS', 'JWT_PUBLIC_KEYS を設定してください（`pnpm keygen` で作成）'],
    ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_ID を設定してください'],
    ['GITHUB_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET を設定してください'],
    ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_ID を設定してください'],
    ['GOOGLE_CLIENT_SECRET', 'GOOGLE_CLIENT_SECRET を設定してください'],
    ['RESEND_API_KEY', 'RESEND_API_KEY を設定してください（Resend の API キーは `re_` で始まる）'],
    ['RESEND_BASE_URL', 'RESEND_BASE_URL を設定してください'],
    ['MAIL_FROM', 'MAIL_FROM を設定してください'],
    ['TOTP_ENCRYPTION_KEY', 'TOTP_ENCRYPTION_KEY を設定してください'],
  ])('%s', (name, message) => {
    test('無いと起動時に失敗し、何を設定するかを伝える', async () => {
      const failure = await readStartupFailure(
        Object.fromEntries(Object.entries(valid).filter(([key]) => key !== name)),
      )
      expect(failure).toContain('環境変数が不正です')
      expect(failure).toContain(message)
    })

    test('空だと起動時に失敗し、何を設定するかを伝える', async () => {
      const failure = await readStartupFailure({ ...valid, [name]: '' })
      expect(failure).toContain('環境変数が不正です')
      expect(failure).toContain(message)
    })
  })

  test('JSON でない秘密鍵は起動時に失敗し、鍵をメッセージに出さない', async () => {
    const failure = await readStartupFailure({
      ...valid,
      JWT_PRIVATE_KEY: `{${current.privateJwk.d}`,
    })
    expect(failure).toContain('JSON 文字列にしてください')
    expect(failure).not.toContain(current.privateJwk.d)
  })

  test('形の違う秘密鍵は起動時に失敗し、鍵をメッセージに出さない', async () => {
    const failure = await readStartupFailure({
      ...valid,
      JWT_PRIVATE_KEY: JSON.stringify({ ...current.privateJwk, kty: 'RSA' }),
    })
    expect(failure).toContain('環境変数が不正です')
    expect(failure).toContain('JWT_PRIVATE_KEY')
    expect(failure).not.toContain(current.privateJwk.d)
  })

  test('秘密鍵に対応する鍵が無い公開鍵は起動時に失敗する', async () => {
    const failure = await readStartupFailure({
      ...valid,
      JWT_PUBLIC_KEYS: JSON.stringify({ keys: [other.publicJwk] }),
    })
    expect(failure).toContain(
      'JWT_PUBLIC_KEYS には JWT_PRIVATE_KEY の公開鍵（同じ kid と x）を入れてください',
    )
  })

  test('秘密鍵と同じ kid でも別の鍵の公開鍵は起動時に失敗する', async () => {
    const failure = await readStartupFailure({
      ...valid,
      JWT_PUBLIC_KEYS: JSON.stringify({
        keys: [{ ...other.publicJwk, kid: current.publicJwk.kid }],
      }),
    })
    expect(failure).toContain('JWT_PUBLIC_KEYS には JWT_PRIVATE_KEY の公開鍵')
  })

  test('同じ kid の公開鍵が 2 つあると起動時に失敗する', async () => {
    const failure = await readStartupFailure({
      ...valid,
      JWT_PUBLIC_KEYS: JSON.stringify({
        keys: [current.publicJwk, { ...other.publicJwk, kid: current.publicJwk.kid }],
      }),
    })
    expect(failure).toContain('JWT_PUBLIC_KEYS の鍵の kid は重複させないでください')
  })

  test('`re_` で始まらない Resend の API キーは起動時に失敗し、キーをメッセージに出さない', async () => {
    const failure = await readStartupFailure({ ...valid, RESEND_API_KEY: 'sk_live_123456789' })
    expect(failure).toContain('RESEND_API_KEY を設定してください')
    expect(failure).not.toContain('sk_live_123456789')
  })

  test.each([
    ['Resend の API', 'https://api.resend.com'],
    ['resend-local', 'http://localhost:8005'],
    ['ポート無しの localhost', 'http://localhost'],
    ['パス付きの localhost', 'http://localhost:8005/'],
    ['ループバックアドレス', 'http://127.0.0.1:8005'],
  ])('メールの送り先は %s にできる', async (_name, url) => {
    const env = await loadEnv({ ...valid, RESEND_BASE_URL: url })
    expect(env.RESEND_BASE_URL).toBe(url)
  })

  test.each([
    ['ほかのホスト', 'http://resend.example.com'],
    ['localhost で始まるだけのホスト', 'http://localhost.example.com'],
    ['localhost をユーザー名に入れたホスト', 'http://localhost@example.com'],
  ])(
    '暗号化しない HTTP で %s に送る設定は起動時に失敗する（API キーが漏れる）',
    async (_name, url) => {
      const failure = await readStartupFailure({ ...valid, RESEND_BASE_URL: url })
      expect(failure).toContain('RESEND_BASE_URL は https にしてください（http は localhost だけ）')
    },
  )

  test('URL でないメールの送り先は起動時に失敗する', async () => {
    const failure = await readStartupFailure({ ...valid, RESEND_BASE_URL: 'api.resend.com' })
    expect(failure).toContain('RESEND_BASE_URL を設定してください')
  })

  test.each([
    ['短い', (key: string) => key.slice(1)],
    ['長い', (key: string) => `${key}A`],
    ['base64url でない', (key: string) => `${key.slice(1)}+`],
  ])('%s TOTP の暗号化の鍵は起動時に失敗し、鍵をメッセージに出さない', async (_name, change) => {
    const key = change(totpEncryptionKey)
    const failure = await readStartupFailure({ ...valid, TOTP_ENCRYPTION_KEY: key })
    expect(failure).toContain('TOTP_ENCRYPTION_KEY を設定してください')
    expect(failure).not.toContain(key)
  })
})
