import { bindings, defineConfig } from 'cf/config'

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
    env: {
      DB: bindings.d1({
        name: 'zod-openapi-hono-auth-neverthrow',
        id: '00000000000000000000000000000000',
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
