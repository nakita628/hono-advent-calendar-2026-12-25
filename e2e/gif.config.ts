import { defineConfig } from '@playwright/test'

import config from './playwright.config.ts'

// `pnpm gif` の設定。主な流れのテスト（`@gif-` の印）を、目で追える速さで動かして録画する。
export default defineConfig<{ gif: boolean }, { app: string }>(config, {
  timeout: 120_000,
  use: {
    gif: true,
    // スマートフォンの幅。README に並べて小さく表示しても、文字が読める。奇数にすると、録画が 1px 縮んで
    // 文字がぼける。
    viewport: { width: 376, height: 640 },
    // 操作を 1 つ終えるたびに止まり、変わった画面を見せる。
    launchOptions: { ...config.use?.launchOptions, slowMo: 900 },
  },
})
