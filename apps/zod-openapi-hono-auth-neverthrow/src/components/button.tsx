import * as stylex from '@stylexjs/stylex'
import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'

import { colors, font, radius, space } from '@/styles/tokens.stylex'

// `styles[variant]` と `styles[size]` は、ただのプロパティ参照。StyleX には、バリアントのための
// API が要らない。`stylex.props()` は後から渡したものが勝つので、バリアントには `base` と違う
// ところだけを書く。
const styles = stylex.create({
  base: {
    borderRadius: radius.md,
    borderStyle: 'solid',
    borderWidth: 1,
    alignItems: 'center',
    cursor: 'pointer',
    display: 'inline-flex',
    fontFamily: font.sans,
    fontWeight: 700,
    justifyContent: 'center',
    lineHeight: 1.5,
    opacity: { default: 1, ':disabled': 0.5 },
    outlineColor: colors.focus,
    outlineOffset: 2,
    outlineStyle: { default: 'none', ':focus-visible': 'solid' },
    outlineWidth: 2,
    // 無効なボタンはポインターに反応しないので、ホバーの色も出ない。もう一方の場合の値は、わざと
    // 書いていない。消えかけているトーストの中のボタンは、トーストの `pointer-events: none` を
    // 引き継ぐ必要がある。引き継がないと、まだ押せてしまう。
    pointerEvents: { default: null, ':disabled': 'none' },
    textAlign: 'center',
    textDecorationLine: 'none',
    transitionDuration: '120ms',
    transitionProperty: 'background-color, border-color, color',
  },
  medium: {
    paddingBlock: space.sm,
    paddingInline: space.lg,
    fontSize: font.md,
  },
  small: {
    paddingBlock: space.xs,
    paddingInline: space.md,
    fontSize: font.sm,
  },
  /** その画面の主な操作 */
  primary: {
    borderColor: 'transparent',
    backgroundColor: {
      default: colors.accent,
      // タッチ画面では、タップの後も `:hover` が残る。ホバーの色は、本物のポインターがある
      // ときだけにする。
      ':hover': { default: null, '@media (hover: hover)': colors.accentHover },
    },
    color: colors.onAccent,
  },
  /** 主な操作の隣に置く操作 */
  secondary: {
    borderColor: colors.borderStrong,
    backgroundColor: {
      default: colors.surface,
      ':hover': { default: null, '@media (hover: hover)': colors.surfaceHover },
    },
    color: colors.text,
  },
  /** 取り消せない操作 */
  danger: {
    borderColor: 'transparent',
    backgroundColor: {
      default: colors.danger,
      ':hover': { default: null, '@media (hover: hover)': colors.dangerHover },
    },
    color: colors.onDanger,
  },
  /** リンクのように見せる操作 */
  link: {
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    color: {
      default: colors.accent,
      ':hover': { default: null, '@media (hover: hover)': colors.accentHover },
    },
    fontWeight: 400,
    textDecorationLine: 'underline',
  },
  /** 取り消せない操作へのリンク */
  dangerLink: {
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    color: {
      default: colors.danger,
      ':hover': { default: null, '@media (hover: hover)': colors.dangerHover },
    },
    fontWeight: 400,
    textDecorationLine: 'underline',
  },
})

type Look = {
  /** どんな操作か。見た目はここから決まる。 */
  readonly variant?: 'primary' | 'secondary' | 'danger' | 'link' | 'dangerLink'
  readonly size?: 'medium' | 'small'
}

/**
 * ボタン。見た目は `variant` と `size` だけで決まる。`className` と `style` は受け取らないので、
 * アプリのボタンは必ずどれかのバリアントになる。
 */
export function Button({
  variant = 'primary',
  size = 'medium',
  type = 'button',
  ...props
}: Omit<ComponentProps<'button'>, 'className' | 'style'> & Look) {
  return (
    <button {...props} type={type} {...stylex.props(styles.base, styles[size], styles[variant])} />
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
    <a {...props} {...stylex.props(styles.base, styles[size], styles[variant])}>
      {children}
    </a>
  )
}

/**
 * アプリの別のページへの、文字のリンク。ルーターのリンクなので、再読み込みせずにページが変わる。
 * `to` には、アプリにルートのあるパスしか渡せない。
 */
export function PageLink(props: {
  readonly to: NonNullable<LinkProps['to']>
  readonly children: ReactNode
}) {
  return (
    <Link to={props.to} {...stylex.props(styles.base, styles.small, styles.link)}>
      {props.children}
    </Link>
  )
}
