import { defineConfig } from '@pandacss/dev'

export default defineConfig({
  // Panda v2 はプリセットを自動では入れない。`preset-base` がユーティリティと条件（`bg`・`px`・
  // `_disabled` など）を、`preset-panda` が既定のテーマ（色・余白・文字サイズ）を持ち込む。
  presets: ['@pandacss/preset-base', '@pandacss/preset-panda'],
  // Panda のリセット CSS（すべてのページの土台になるスタイル）。
  preflight: true,
  // `css()` などを使う場所。ここに挙げたファイルだけからスタイルを読み取る。
  include: ['./src/**/*.{ts,tsx}'],
  exclude: ['./src/api/**', './src/db/**'],
  // `panda codegen` がランタイムを出力する先（`styled-system/css` として import する）。
  // コミットしない。
  outdir: 'styled-system',
})
