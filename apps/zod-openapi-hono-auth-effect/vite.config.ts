import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus'

import { preset } from './lint/preset'

// Vite+ の設定はこれ 1 つ。開発サーバーとビルド、lint とフォーマット（`vp check`）、単体テスト
// （`vp test`）。
export default defineConfig(({ mode }) => ({
  // lint とフォーマットの設定は lint/ にある（プリセットと自作のルール）。lint/ 自身は、
  // フォーマットはするが lint はしない。自作のルールは型の無い AST を扱う素の JS で、src/ 向けの
  // 型を使うルールが合わない。
  ...preset({ tailwind: true, lintIgnore: ['lint/**'] }),
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    // `vp test` は `test` モードで動く。Cloudflare のプラグインは Vitest の開発サーバーと
    // 同居できない（"There is already a server associated with the config."）。単体テストには
    // 要らない。対象は純粋関数で、Node でそのまま動く。
    ...(mode === 'test' ? [] : [cloudflare()]),
  ],
  resolve: { tsconfigPaths: true },
  // 単体テストの対象は domain だけ。ほかの層と画面は、リポジトリ直下の e2e/ が確かめる。
  test: { include: ['src/api/domain/**/*.test.ts'] },
}))
