import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import { cva } from 'styled-system/css'

const button = cva({
  base: {
    display: 'inline-flex',
    cursor: 'pointer',
    alignItems: 'center',
    justifyContent: 'center',
    rounded: 'md',
    borderWidth: '1px',
    textAlign: 'center',
    fontFamily: 'sans',
    lineHeight: 1.5,
    outlineWidth: '2px',
    outlineStyle: { base: 'none', _focusVisible: 'solid' },
    outlineOffset: '2px',
    outlineColor: 'focus',
    transitionDuration: '120ms',
    transitionProperty: 'background-color, border-color, color',
    // 無効なボタンはポインターに反応しないので、ホバーの色も出ない。
    _disabled: { opacity: 0.5, pointerEvents: 'none' },
  },
  // タッチ画面では、タップの後も `:hover` が残る。ホバーの色は、本物のポインターがあるときだけにする。
  variants: {
    variant: {
      /** その画面の主な操作 */
      primary: {
        borderColor: 'transparent',
        bg: { base: 'accent', '@media (hover: hover)': { _hover: 'accentHover' } },
        fontWeight: 'bold',
        color: 'onAccent',
      },
      /** 主な操作の隣に置く操作 */
      secondary: {
        borderColor: 'borderStrong',
        bg: { base: 'surface', '@media (hover: hover)': { _hover: 'surfaceHover' } },
        fontWeight: 'bold',
        color: 'text',
      },
      /** 取り消せない操作 */
      danger: {
        borderColor: 'transparent',
        bg: { base: 'danger', '@media (hover: hover)': { _hover: 'dangerHover' } },
        fontWeight: 'bold',
        color: 'onDanger',
      },
      /** リンクのように見せる操作 */
      link: {
        borderColor: 'transparent',
        color: { base: 'accent', '@media (hover: hover)': { _hover: 'accentHover' } },
        textDecoration: 'underline',
      },
      /** 取り消せない操作へのリンク */
      dangerLink: {
        borderColor: 'transparent',
        color: { base: 'danger', '@media (hover: hover)': { _hover: 'dangerHover' } },
        textDecoration: 'underline',
      },
    },
    size: {
      medium: { px: 'lg', py: 'sm', fontSize: 'md' },
      small: { px: 'md', py: 'xs', fontSize: 'sm' },
    },
  },
})

type Look = {
  /** どんな操作か。見た目はここから決まる */
  readonly variant?: 'primary' | 'secondary' | 'danger' | 'link' | 'dangerLink'
  /** 大きさ。省略すると `medium` */
  readonly size?: 'medium' | 'small'
}

type ButtonProps = Omit<ComponentProps<'button'>, 'className' | 'style'> & Look

/**
 * ボタン。見た目は `variant` と `size` だけで決まる。`className` と `style` は受け取らないので、
 * アプリのボタンは必ずどれかのバリアントになる。`type="submit"` を渡さない限り、フォームを送信しない。
 */
export function Button({
  variant = 'primary',
  size = 'medium',
  type = 'button',
  ...props
}: ButtonProps) {
  return <button {...props} type={type} className={button({ variant, size })} />
}

type ButtonLinkProps = Omit<ComponentProps<'a'>, 'className' | 'style'> & Look

/**
 * ボタンのように見えるリンク。ページ遷移になる操作に使う。サーバーがリダイレクトで答える、
 * プロバイダーでのログインがそれ。
 */
export function ButtonLink({
  variant = 'secondary',
  size = 'medium',
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <a {...props} className={button({ variant, size })}>
      {children}
    </a>
  )
}

type PageLinkProps = {
  /** 行き先。アプリにルートのあるパスしか渡せない */
  readonly to: NonNullable<LinkProps['to']>
  /** リンクの文字 */
  readonly children: ReactNode
}

/** アプリの別のページへの、文字のリンク。ルーターのリンクなので、再読み込みせずにページが変わる。 */
export function PageLink(props: PageLinkProps) {
  return (
    <Link to={props.to} className={button({ variant: 'link', size: 'small' })}>
      {props.children}
    </Link>
  )
}
