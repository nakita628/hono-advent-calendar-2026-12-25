/**
 * テストで `cloudflare:workers` の代わりになる（vitest.config.ts の alias）。
 *
 * `env.DB` は本物の D1。Miniflare がインメモリで動かし、migrations/ のスキーマを入れてある。
 * 署名鍵と TOTP の暗号化の鍵はテストファイルごとに作る。OAuth のシークレットと Resend の値は
 * 固定の文字列で、テストは（偽の）プロバイダーや（偽の）Resend へのリクエストの中にそれを探す。
 */
import { readdirSync, readFileSync } from 'node:fs'

import { Miniflare } from 'miniflare'

import { generateEnv } from '../scripts/keys.ts'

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

export const env = {
  DB,
  ...(await generateEnv()),
  GITHUB_CLIENT_ID: 'github-client-id',
  GITHUB_CLIENT_SECRET: 'github-client-secret',
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  RESEND_API_KEY: 're_test',
  // 末尾のスラッシュは、service が取り除くことを確かめるために付けてある。
  RESEND_BASE_URL: 'https://resend.test/',
  MAIL_FROM: 'zod-openapi-hono-auth <auth@example.com>',
}
