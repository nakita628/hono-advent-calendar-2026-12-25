import { defineConfig } from '@pandacss/dev'

export default defineConfig({
  // Panda v2 はプリセットを自動では入れない。`preset-base` がユーティリティと条件（`bg`・`px`・
  // `_disabled` など）を持ち込む。既定のテーマ（色・余白・文字サイズ）は入れず、下のデザイントークン
  // だけを使う。
  presets: ['@pandacss/preset-base'],
  // Panda のリセット CSS（すべてのページの土台になるスタイル）。
  preflight: true,
  globalCss: {
    // スクロールバーとブラウザ標準の部品も、デザイントークンと同じくシステムの配色に従う。
    ':root': { colorScheme: 'light dark' },
    body: { WebkitFontSmoothing: 'antialiased' },
    // Panda のリセットは、見出しを折り返したときに行の長さを揃える。ほかの 2 アプリには無いので、
    // 折り返し方は親から引き継ぐだけにする。
    'h1, h2, p': { textWrap: 'inherit', overflowWrap: 'inherit' },
  },
  // デザイントークン。見た目は 3 アプリで同じなので、値も Effect 版（src/style.css）と neverthrow 版
  // （src/styles/tokens.stylex.ts）に揃える。
  theme: {
    tokens: {
      spacing: {
        xs: { value: '4px' },
        sm: { value: '8px' },
        md: { value: '12px' },
        lg: { value: '16px' },
        xl: { value: '24px' },
        xxl: { value: '32px' },
      },
      radii: {
        sm: { value: '6px' },
        md: { value: '8px' },
        lg: { value: '16px' },
        full: { value: '9999px' },
      },
      fonts: {
        sans: {
          value:
            "system-ui, -apple-system, 'Segoe UI', 'Hiragino Sans', 'Noto Sans JP', sans-serif",
        },
        // 1 文字ずつ読むキーやコード
        mono: {
          value: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
        },
      },
      fontSizes: {
        sm: { value: '0.875rem' },
        md: { value: '1rem' },
        xl: { value: '1.5rem' },
      },
    },
    // 明るい配色（`base`）と暗い配色（`_osDark`）で値が変わるもの。名前は見た目ではなく、何のための
    // 色かを表す。どちらの配色でも、文字と背景のコントラストは 4.5:1 以上、操作部品の枠線は 3:1 以上に
    // する（WCAG 2.2 AA）。
    semanticTokens: {
      colors: {
        // すべての後ろにあるページの背景
        background: { value: { base: '#faf7f2', _osDark: '#14110f' } },
        // カード・入力欄・トースト
        surface: { value: { base: '#ffffff', _osDark: '#1f1b18' } },
        // ポインターが乗っている面
        surfaceHover: { value: { base: '#f3ede4', _osDark: '#2b2520' } },
        // 区切るためだけの線
        border: { value: { base: '#e2d9cc', _osDark: '#3a332c' } },
        // 操作部品の縁
        borderStrong: { value: { base: '#948a7e', _osDark: '#7d7368' } },
        text: { value: { base: '#1f1a15', _osDark: '#f5efe6' } },
        textMuted: { value: { base: '#6b6157', _osDark: '#a89d90' } },
        // 目を引くためのただ 1 つの色。主な操作とリンク
        accent: { value: { base: '#c2410c', _osDark: '#fb923c' } },
        accentHover: { value: { base: '#9a3412', _osDark: '#fdba74' } },
        // `accent` の上の文字
        onAccent: { value: { base: '#ffffff', _osDark: '#1f1a15' } },
        // エラーと、取り消せない操作
        danger: { value: { base: '#b91c1c', _osDark: '#f87171' } },
        dangerHover: { value: { base: '#991b1b', _osDark: '#fca5a5' } },
        // `danger` の上の文字
        onDanger: { value: { base: '#ffffff', _osDark: '#1f1a15' } },
        // エラーメッセージの背景
        dangerSubtle: { value: { base: '#fef2f2', _osDark: '#2b1616' } },
        success: { value: { base: '#15803d', _osDark: '#4ade80' } },
        // フォーカスリング
        focus: { value: { base: '#ea580c', _osDark: '#fdba74' } },
        shadow: { value: { base: 'rgb(31 26 21 / 0.08)', _osDark: 'rgb(0 0 0 / 0.5)' } },
      },
      shadows: {
        card: { value: '0 1px 2px {colors.shadow}, 0 12px 32px {colors.shadow}' },
        toast: { value: '0 8px 24px {colors.shadow}' },
      },
    },
    // トーストは下の端から出てきて、同じように消える。
    keyframes: {
      toastEnter: {
        from: { opacity: '0', transform: 'translateY(12px) scale(0.96)' },
        to: { opacity: '1', transform: 'translateY(0) scale(1)' },
      },
      toastLeave: {
        from: { opacity: '1', transform: 'translateY(0) scale(1)' },
        to: { opacity: '0', transform: 'translateY(12px) scale(0.96)' },
      },
    },
  },
  // `css()` などを使う場所。ここに挙げたファイルだけからスタイルを読み取る。
  include: ['./src/**/*.{ts,tsx}'],
  exclude: ['./src/api/**', './src/db/**'],
  // `panda codegen` がランタイムを出力する先（`styled-system/css` として import する）。
  // コミットしない。
  outdir: 'styled-system',
})
