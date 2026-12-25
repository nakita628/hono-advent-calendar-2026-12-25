import { cloudflare } from '@cloudflare/vite-plugin'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus'

// 生成されたファイルはフォーマットも lint もしない。
const ignorePatterns = [
  '**/node_modules/**',
  '**/dist/**',
  '**/*.gen.ts',
  'src/api/routes/index.ts',
  'src/hooks/index.ts',
  'src/db/schema.ts',
  'migrations/**',
  'styled-system/**',
  'coverage/**',
  '.cloudflare/**',
]

// Panda CSS は PostCSS のプラグイン（postcss.config.cjs）として動くので、Vite のプラグインは
// 要らない。
export default defineConfig({
  fmt: {
    printWidth: 100,
    singleQuote: true,
    semi: false,
    sortPackageJson: true,
    sortImports: {},
    ignorePatterns: [...ignorePatterns, 'api.md', 'docs/**'],
  },
  lint: {
    ignorePatterns,
    options: { typeAware: true, typeCheck: true },
  },
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), cloudflare()],
  resolve: { tsconfigPaths: true },
})
