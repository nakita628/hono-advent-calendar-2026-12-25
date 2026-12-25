import { fileURLToPath } from 'node:url'

import { cloudflare } from '@cloudflare/vite-plugin'
import stylex from '@stylexjs/unplugin'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus'

// 生成したファイルは、フォーマットも lint もしない。
const ignorePatterns = [
  '**/node_modules/**',
  '**/dist/**',
  '**/*.gen.ts',
  'src/api/routes/index.ts',
  'src/hooks/index.ts',
  'src/db/schema.ts',
  'migrations/**',
  '.cloudflare/**',
]

// src/api の各層が import してはいけないもの。依存の向きは 1 方向。
//
//   handlers  →  usecases  →  services  →  infra
//                   ↓
//                domain（純粋関数。zod だけ）
//
// ミドルウェアは、トークンの service と更新の usecase を呼ぶ。`constants`・`errors`・`lib` はどの
// 層にも依存しない。main.tsp から生成したスキーマ（`@/api/routes`）は HTTP の契約なので、使うのは
// handler（と、それをルートに結び付ける src/api/index.ts）だけ。
//
// 同じ名前を 2 行に書くのは、`services` と `services/jwt` の両方に当てるため。エイリアスでも相対パス
// でも当たる。
const layers = [
  {
    files: ['src/api/domain/**'],
    group: [
      '@/**',
      'neverthrow',
      'hono',
      'hono/**',
      'cloudflare:*',
      'drizzle-orm',
      'drizzle-orm/**',
    ],
    message: 'domain は純粋に保つ。import してよいのは zod と、自分の層のファイルだけ。',
  },
  {
    files: ['src/api/usecases/**'],
    // barrel は隣のファイルを再 export するだけ。
    excludeFiles: ['src/api/usecases/index.ts'],
    group: [
      './*',
      '**/{usecases,infra,handlers,middleware,routes}',
      '**/{usecases,infra,handlers,middleware,routes}/**',
      '@/data',
      '@/db',
      'hono',
      'hono/**',
      'cloudflare:*',
      'drizzle-orm',
      'drizzle-orm/**',
    ],
    message:
      'usecase は service と domain を組み合わせる。HTTP・データベース・ほかの usecase のことは知らない。',
  },
  {
    files: ['src/api/services/**'],
    excludeFiles: ['src/api/services/index.ts'],
    group: [
      './*',
      '**/{services,usecases,domain,handlers,middleware,routes}',
      '**/{services,usecases,domain,handlers,middleware,routes}/**',
    ],
    message:
      'service の仕事は 1 つだけ。ほかの service・usecase・handler・domain のことは知らない。',
  },
  {
    files: ['src/api/handlers/**'],
    group: [
      '**/{services,domain,infra,middleware}',
      '**/{services,domain,infra,middleware}/**',
      '@/data',
      '@/db',
    ],
    message: 'handler が呼ぶのは usecase 1 つ。service・domain・データベースには直接触れない。',
  },
  {
    files: ['src/api/middleware/**'],
    group: [
      '**/{domain,infra,handlers,routes}',
      '**/{domain,infra,handlers,routes}/**',
      '@/data',
      '@/db',
    ],
    message: 'ミドルウェアが呼んでよいのは、トークンの service と更新の usecase だけ。',
  },
  {
    files: ['src/api/infra/**'],
    group: [
      '**/{usecases,services,domain,handlers,middleware,routes}',
      '**/{usecases,services,domain,handlers,middleware,routes}/**',
    ],
    message: 'infra は、自分より上の層のことを知らない。',
  },
  {
    files: ['src/api/constants/**', 'src/api/errors/**', 'src/api/lib/**'],
    group: ['@/**'],
    message: '`constants`・`errors`・`lib` はどの層にも依存しない。',
  },
]

// Vite+ の設定はこれ 1 つ。開発サーバーとビルド、lint とフォーマット（`vp check`）、単体テスト
// （`vp test`）。
export default defineConfig(({ mode }) => ({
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
    // StyleX の lint ルール。コンパイラが拒否するもの、黙って捨てるものを、書いているうちに
    // 知らせる。
    jsPlugins: ['@stylexjs/eslint-plugin'],
    rules: {
      // await しない `ResultAsync` は、誰も見ない失敗になる。`Promise` ではなく thenable なので、
      // thenable も見るようにルールに伝える。
      'typescript/no-floating-promises': ['error', { checkThenables: true }],
      '@stylexjs/valid-styles': 'error',
      '@stylexjs/valid-shorthands': 'error',
      '@stylexjs/no-unused': 'error',
      '@stylexjs/no-conflicting-props': 'error',
      '@stylexjs/no-legacy-contextual-styles': 'error',
      '@stylexjs/no-lookahead-selectors': 'error',
      '@stylexjs/no-nonstandard-styles': 'error',
      '@stylexjs/enforce-extension': ['error', { themeFileExtension: '.stylex.ts' }],
      '@stylexjs/sort-keys': 'error',
    },
    overrides: layers.map((layer) => ({
      files: layer.files,
      excludeFiles: layer.excludeFiles ?? [],
      rules: {
        'no-restricted-imports': [
          'error',
          { patterns: [{ group: layer.group, message: layer.message }] },
        ],
      },
    })),
  },
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    // StyleX は `stylex.create()` をコンパイルして消し、CSS を集める。React のプラグインより先に
    // ソースを見る必要がある。集めた CSS は、アプリが import するスタイルシート（src/style.css）に
    // 足す。
    stylex.vite({
      dev: mode === 'development',
      // どの規則もカスケードレイヤーに入れるので、どれが勝つかはセレクターの詳細度ではなく、
      // レイヤーの順番で決まる。グローバルなリセット（src/style.css）のレイヤーは StyleX の
      // レイヤーより前に置く。StyleX で書いたスタイルが、いつもリセットに勝つ。
      useCSSLayers: { before: ['reset'] },
      // StyleX は集めた CSS を Lightning CSS に渡す。ビルドでは、Vite がほかのスタイルシートに
      // するのと同じように縮める。
      lightningcssOptions: { minify: mode === 'production' },
      // デザイントークン（src/styles/tokens.stylex.ts）は `@/` エイリアスで import している。
      aliases: { '@/*': [fileURLToPath(new URL('src/*', import.meta.url))] },
      unstable_moduleResolution: { type: 'commonJS', rootDir: import.meta.dirname },
    }),
    react(),
    // `vp test` は `test` モードで動く。Cloudflare のプラグインは Vitest の開発サーバーと
    // 同居できない（"There is already a server associated with the config."）。単体テストには
    // 要らない。対象は純粋関数で、Node でそのまま動く。
    ...(mode === 'test' ? [] : [cloudflare()]),
  ],
  resolve: { tsconfigPaths: true },
  // 単体テストの対象は domain だけ。API の判断は、そこで純粋関数になっている。
  test: { include: ['src/api/domain/**/*.test.ts'] },
}))
