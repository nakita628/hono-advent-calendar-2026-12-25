/**
 * テストで `cloudflare:workers` の代わりになる（vitest.config.ts の alias）。
 *
 * `env.DB` は本物の D1。Miniflare がインメモリで動かし、migrations/ のスキーマを入れてある。
 * 署名鍵と TOTP の暗号化の鍵はテストファイルごとに作る。OAuth のシークレットと Resend の値は
 * 固定の文字列で、テストは（偽の）プロバイダーや（偽の）Resend へのリクエストの中にそれを探す。
 * 回数制限は、テストごとに数え直せるように、数えるだけの代わりを使う（test/setup.ts が空にする）。
 */
import { readdirSync, readFileSync } from 'node:fs'

import { exportJWK, generateKeyPair, generateSecret } from 'jose'
import { Miniflare } from 'miniflare'

// 何もしない Worker。D1 のバインディングを持たせるためだけにある。
export const miniflare = new Miniflare({
  workers: [
    {
      config: {
        name: 'zod-openapi-hono-auth-test',
        compatibilityDate: '2026-11-27',
        env: { DB: { type: 'd1', id: 'zod-openapi-hono-auth-test' } },
        manifest: {
          mainModule: 'index.js',
          modules: {
            'index.js': {
              type: 'esm',
              contents: 'export default { fetch() { return new Response(null, { status: 404 }) } }',
            },
          },
        },
      },
    },
  ],
})

const DB = await miniflare.getD1Database('DB')

// migrations/ の SQL（`pnpm generate` で作る）を 1 文ずつ実行する。
const migrations = new URL('../migrations/', import.meta.url)
for (const name of readdirSync(migrations).toSorted()) {
  const sql = readFileSync(new URL(`${name}/migration.sql`, migrations), 'utf8')
  for (const statement of sql.split('--> statement-breakpoint')) {
    if (statement.trim() !== '') {
      await DB.prepare(statement).run()
    }
  }
}

// 秘密鍵の JWK には公開鍵（`x`）も入っている。秘密なのは `d` だけ。
const pair = await generateKeyPair('EdDSA', { extractable: true })
const { x, d } = await exportJWK(pair.privateKey)
const key = { kty: 'OKP', crv: 'Ed25519', x, kid: 'test', alg: 'EdDSA' }
const totpKey = await exportJWK(await generateSecret('A256GCM', { extractable: true }))

/** 回数制限が数えた回数。キーは `cloudflare.config.ts` のバインディング名とメールアドレス。 */
export const rateLimitCounts = new Map<string, number>()

export const env = {
  DB,
  LOGIN_RATE_LIMITER: {
    limit({ key }: { readonly key: string }) {
      const count = (rateLimitCounts.get(`login:${key}`) ?? 0) + 1
      rateLimitCounts.set(`login:${key}`, count)
      return Promise.resolve({ success: count <= 10 })
    },
  },
  MAIL_RATE_LIMITER: {
    limit({ key }: { readonly key: string }) {
      const count = (rateLimitCounts.get(`mail:${key}`) ?? 0) + 1
      rateLimitCounts.set(`mail:${key}`, count)
      return Promise.resolve({ success: count <= 5 })
    },
  },
  JWT_PRIVATE_KEY: JSON.stringify({ ...key, d }),
  JWT_PUBLIC_KEYS: JSON.stringify({ keys: [{ ...key, use: 'sig' }] }),
  TOTP_ENCRYPTION_KEY: totpKey.k,
  GITHUB_CLIENT_ID: 'github-client-id',
  GITHUB_CLIENT_SECRET: 'github-client-secret',
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  RESEND_API_KEY: 're_test',
  // 末尾のスラッシュは、service が取り除くことを確かめるために付けてある。
  RESEND_BASE_URL: 'https://resend.test/',
  MAIL_FROM: 'zod-openapi-hono-auth <auth@example.com>',
}
