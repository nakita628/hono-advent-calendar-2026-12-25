import { defineConfig, devices } from '@playwright/test'

import { APP_ORIGIN } from './e2e/origins.ts'

const isCi = process.env['CI'] !== undefined

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: isCi ? 'github' : 'list',
  use: {
    baseURL: APP_ORIGIN,
    trace: 'retain-on-failure',
  },
  projects: [
    // API を、ブラウザではないクライアントのように直接呼ぶ。このテストはブラウザを開かない。
    { name: 'api', testIgnore: '**/auth.spec.ts' },
    // 画面を、ブラウザで確かめる。テストは 1 つの worker で順に動くので、開くブラウザは一度に
    // 1 つ。小さいマシンで同時にいくつも開くのは重く、テストの数も少ない。
    {
      name: 'chromium',
      testMatch: '**/auth.spec.ts',
      fullyParallel: false,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // ビルドした Worker を、偽の GitHub / Google と並べて Miniflare で動かす。
  webServer: {
    command: 'vp build && node e2e/server.ts',
    url: APP_ORIGIN,
    reuseExistingServer: !isCi,
    timeout: 120_000,
  },
})
