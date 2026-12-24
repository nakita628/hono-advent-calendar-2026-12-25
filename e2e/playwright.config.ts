import { defineConfig, devices } from '@playwright/test'

const isCi = process.env['CI'] !== undefined

// 同じテストを 3 つのアプリに流す。どのアプリも、先に計測用のビルドを作る。
const apps = {
  plain: 'zod-openapi-hono-auth',
  effect: 'zod-openapi-hono-auth-effect',
  neverthrow: 'zod-openapi-hono-auth-neverthrow',
}

export default defineConfig<object, { app: string }>({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: isCi,
  workers: 4,
  reporter: isCi ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'ja-JP',
    // ブラウザを、テストのサーバーのほかには繋がらないようにする。
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] },
  },
  projects: [
    ...Object.entries(apps).flatMap(([name, app]) => [
      { name: `${name}-build`, testDir: '.', testMatch: 'build.setup.ts', use: { app } },
      { name, testIgnore: 'look.spec.ts', dependencies: [`${name}-build`], use: { app } },
    ]),
    // 3 つのアプリの画面を撮り、互いに比べる。比べる元の画像は毎回撮り直すので、git には入れない。
    {
      name: 'look',
      testMatch: 'look.spec.ts',
      dependencies: Object.keys(apps).map((name) => `${name}-build`),
      snapshotPathTemplate: 'test-results/look/{arg}{ext}',
    },
  ],
})
