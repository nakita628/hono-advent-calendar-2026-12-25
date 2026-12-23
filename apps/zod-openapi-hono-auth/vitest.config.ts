import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vite-plus'

// テストは Node で動かし、vite.config.ts の Cloudflare Vite プラグインは使わない。API が
// Workers ランタイムから必要とするのは `cloudflare:workers` の `env` だけなので、そのモジュールを
// test/cloudflare-workers.ts に差し替える。中身は Miniflare の本物の D1（インメモリ）と、
// その場で作る署名鍵。
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      'cloudflare:workers': fileURLToPath(new URL('test/cloudflare-workers.ts', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    // base64.ts は Node 24 の `toBase64` / `toHex` を直すので、ほかより先に実行する。
    setupFiles: ['test/base64.ts', 'test/setup.ts'],
    // テストファイルごとに Miniflare（workerd のプロセス）を起動する。同時に動かすのは数個で
    // 足りる。
    maxWorkers: 4,
    // `Uint8Array.prototype.toBase64` / `toHex` は Workers にはある。Node 24 ではこの V8 の
    // フラグが要る（Node 25 以降は不要）。
    execArgv: ['--js-base-64'],
    // スパイとスタブ（console・fetch・時計）を次のテストに持ち越さない。
    restoreMocks: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      // 対象は API と環境変数の検証。生成される routes は除く。
      include: ['src/api/**/*.ts', 'src/data/**/*.ts'],
      exclude: ['src/api/routes/**', '**/*.test.ts'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
})
