import type { ComponentProps } from 'react'

// 無効なボタンはポインターに反応しないので、ホバーの色も出ない。
const base =
  'inline-flex cursor-pointer items-center justify-center rounded-md border text-center font-sans leading-normal transition-[background-color,border-color,color] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid disabled:pointer-events-none disabled:opacity-50'

const sizes = {
  medium: 'px-4 py-2 text-md',
  small: 'px-3 py-1 text-sm',
} as const

const variants = {
  /** その画面の主な操作 */
  primary: 'border-transparent bg-accent font-bold text-on-accent hover:bg-accent-hover',
  /** 主な操作の隣に置く操作 */
  secondary: 'border-border-strong bg-surface font-bold text-text hover:bg-surface-hover',
  /** 取り消せない操作 */
  danger: 'border-transparent bg-danger font-bold text-on-danger hover:bg-danger-hover',
  /** リンクのように見せる操作 */
  link: 'border-transparent text-accent underline hover:text-accent-hover',
  /** 取り消せない操作へのリンク */
  dangerLink: 'border-transparent text-danger underline hover:text-danger-hover',
} as const

type Look = {
  /** どんな操作か。見た目はここから決まる。 */
  readonly variant?: keyof typeof variants
  readonly size?: keyof typeof sizes
}

/**
 * ボタン。見た目は `variant` と `size` だけで決まる。`className` と `style` は受け取らないので、
 * アプリのボタンは必ずどれかのバリアントになる。`type="submit"` を渡さない限り、フォームを送信しない。
 */
export function Button({
  variant = 'primary',
  size = 'medium',
  type,
  ...props
}: Omit<ComponentProps<'button'>, 'className' | 'style' | 'type'> &
  Look & { readonly type?: 'submit' }) {
  return (
    <button
      {...props}
      type={type === 'submit' ? 'submit' : 'button'}
      className={`${base} ${sizes[size]} ${variants[variant]}`}
    />
  )
}

/**
 * ボタンのように見えるリンク。ページ遷移になる操作に使う。サーバーがリダイレクトで答える、
 * プロバイダーでのログインがそれ。
 */
export function ButtonLink({
  variant = 'secondary',
  size = 'medium',
  children,
  ...props
}: Omit<ComponentProps<'a'>, 'className' | 'style'> & Look) {
  return (
    <a {...props} className={`${base} ${sizes[size]} ${variants[variant]}`}>
      {children}
    </a>
  )
}
