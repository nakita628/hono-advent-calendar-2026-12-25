import * as stylex from '@stylexjs/stylex'

// デザイントークン。StyleX で値をモジュールの外へ渡せるのは `.stylex.ts` ファイルだけ。
// `stylex.create()` の中で使える外の値は、ここが export するものしかない。

const DARK = '@media (prefers-color-scheme: dark)'

/**
 * 色。`:root` の CSS 変数になる。どれも明るい配色と暗い配色の値を持つので、コンポーネントはどちらの
 * 配色かを知らない。名前は見た目ではなく、何のための色か（`surface`・`accent`）を表す。
 *
 * どちらの配色でも、文字と背景のコントラストは 4.5:1 以上、操作部品の枠線は 3:1 以上にする
 * （WCAG 2.2 AA）。
 */
export const colors = stylex.defineVars({
  /** すべての後ろにあるページの背景 */
  background: { default: '#faf7f2', [DARK]: '#14110f' },
  /** カード・入力欄・トースト */
  surface: { default: '#ffffff', [DARK]: '#1f1b18' },
  /** ポインターが乗っている面 */
  surfaceHover: { default: '#f3ede4', [DARK]: '#2b2520' },
  /** 区切るためだけの線 */
  border: { default: '#e2d9cc', [DARK]: '#3a332c' },
  /** 操作部品の縁 */
  borderStrong: { default: '#948a7e', [DARK]: '#7d7368' },
  text: { default: '#1f1a15', [DARK]: '#f5efe6' },
  textMuted: { default: '#6b6157', [DARK]: '#a89d90' },
  /** 目を引くためのただ 1 つの色。主な操作とリンク */
  accent: { default: '#c2410c', [DARK]: '#fb923c' },
  accentHover: { default: '#9a3412', [DARK]: '#fdba74' },
  /** `accent` の上の文字 */
  onAccent: { default: '#ffffff', [DARK]: '#1f1a15' },
  /** エラーと、取り消せない操作 */
  danger: { default: '#b91c1c', [DARK]: '#f87171' },
  dangerHover: { default: '#991b1b', [DARK]: '#fca5a5' },
  /** `danger` の上の文字 */
  onDanger: { default: '#ffffff', [DARK]: '#1f1a15' },
  /** エラーメッセージの背景 */
  dangerSubtle: { default: '#fef2f2', [DARK]: '#2b1616' },
  success: { default: '#15803d', [DARK]: '#4ade80' },
  /** フォーカスリング */
  focus: { default: '#ea580c', [DARK]: '#fdba74' },
  shadow: { default: 'rgb(31 26 21 / 0.08)', [DARK]: 'rgb(0 0 0 / 0.5)' },
})

// 下の値はテーマで変わらないので、定数にする。StyleX がビルド時に規則の中へ直接書き込み、CSS 変数は
// 作らない。

/** 余白の段階。間隔と内側の余白は、ここの値を使う。 */
export const space = stylex.defineConsts({
  xs: '4px',
  sm: '8px',
  md: '12px',
  lg: '16px',
  xl: '24px',
  xxl: '32px',
})

export const radius = stylex.defineConsts({
  sm: '6px',
  md: '8px',
  lg: '16px',
  full: '9999px',
})

export const font = stylex.defineConsts({
  sans: "system-ui, -apple-system, 'Segoe UI', 'Hiragino Sans', 'Noto Sans JP', sans-serif",
  /** 1 文字ずつ読むキーやコード */
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
  sm: '0.875rem',
  md: '1rem',
  xl: '1.5rem',
})
