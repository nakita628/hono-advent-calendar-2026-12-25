import { bindings, defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'zod-openapi-hono-auth-neverthrow',
    compatibilityDate: '2026-11-27',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: 'src/index.ts',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    triggers: [
      // 1 日 1 回、退会したユーザーのデータと期限の切れた行を消す（UTC。日本時間の 3 時）。
      triggers.scheduled({ schedule: '0 18 * * *' }),
    ],
    env: {
      DB: bindings.d1({
        name: 'zod-openapi-hono-auth-neverthrow',
        id: '00000000000000000000000000000000',
      }),
      // メールアドレスごとの回数制限。`namespace` は、Cloudflare のアカウントの中でほかと重ならない
      // 番号にする（同じ番号どうしは、別の Worker とも回数を共有する）。
      LOGIN_RATE_LIMITER: bindings.rateLimit({
        namespace: '1005',
        simple: { limit: 10, period: 60 },
      }),
      MAIL_RATE_LIMITER: bindings.rateLimit({
        namespace: '1006',
        simple: { limit: 5, period: 60 },
      }),
      JWT_PRIVATE_KEY: bindings.secret(),
      JWT_PUBLIC_KEYS: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      RESEND_API_KEY: bindings.secret(),
      RESEND_BASE_URL: bindings.secret(),
      MAIL_FROM: bindings.secret(),
      TOTP_ENCRYPTION_KEY: bindings.secret(),
    },
  },
})
