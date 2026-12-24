import { expect, test } from '../fixtures.ts'

const names = [
  'JWT_PRIVATE_KEY',
  'JWT_PUBLIC_KEYS',
  'TOTP_ENCRYPTION_KEY',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'RESEND_API_KEY',
  'RESEND_BASE_URL',
  'MAIL_FROM',
] as const

test.describe('起動', () => {
  test('環境変数が足りなければ、何を設定すればよいかを伝えて止まる', async ({
    startServer,
    request,
  }) => {
    const missing = await startServer(Object.fromEntries(names.map((name) => [name, undefined])))
    const empty = await startServer(Object.fromEntries(names.map((name) => [name, ''])))
    for (const server of [missing, empty]) {
      const response = await request.get(`${server.origin}/api/.well-known/jwks.json`)
      expect(response.status()).toBe(500)
      const error = await response.text()
      for (const name of names) {
        expect(error).toContain(`${name} を設定してください`)
      }
    }
  })

  test('形の違う環境変数でも止まる。値は秘密かもしれないので、出さない', async ({
    startServer,
    request,
  }) => {
    const server = await startServer({
      JWT_PRIVATE_KEY: 'wrong-value',
      JWT_PUBLIC_KEYS: '{"keys":"wrong-value"}',
      TOTP_ENCRYPTION_KEY: 'wrong-value',
      RESEND_API_KEY: 'wrong-value',
      // API キーを、暗号化せずに外へ送ることになる。
      RESEND_BASE_URL: 'http://wrong-value.example',
    })
    const response = await request.get(`${server.origin}/api/.well-known/jwks.json`)
    expect(response.status()).toBe(500)
    const error = await response.text()
    for (const name of [
      'JWT_PRIVATE_KEY',
      'JWT_PUBLIC_KEYS',
      'TOTP_ENCRYPTION_KEY',
      'RESEND_API_KEY',
      'RESEND_BASE_URL',
    ]) {
      expect(error).toContain(name)
    }
    expect(error).not.toContain('wrong-value')
  })

  test('署名した鍵で検証できない組み合わせでは止まる', async ({ server, startServer, request }) => {
    const { keys } = JSON.parse(server.env['JWT_PUBLIC_KEYS'] ?? '')
    const [key] = keys
    const otherKey = await startServer({
      JWT_PUBLIC_KEYS: JSON.stringify({ keys: [{ ...key, kid: 'other' }] }),
    })
    const sameKid = await startServer({ JWT_PUBLIC_KEYS: JSON.stringify({ keys: [key, key] }) })
    for (const [started, message] of [
      [otherKey, 'JWT_PUBLIC_KEYS には JWT_PRIVATE_KEY の公開鍵（同じ kid と x）を入れてください'],
      [sameKid, 'JWT_PUBLIC_KEYS の鍵の kid は重複させないでください'],
    ] as const) {
      const response = await request.get(`${started.origin}/api/.well-known/jwks.json`)
      expect(response.status()).toBe(500)
      expect(await response.text()).toContain(message)
    }
  })
})
