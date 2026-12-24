import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'

/**
 * アプリの別のページへの、文字のリンク。ルーターのリンクなので、再読み込みせずにページが変わる。
 * `to` には、アプリにルートのあるパスしか渡せない。
 *
 * 見た目は、部品の `Button` の `link`（`small`）と同じ。
 */
export function PageLink(props: {
  readonly to: NonNullable<LinkProps['to']>
  readonly children: ReactNode
}) {
  return (
    <Link
      to={props.to}
      className="inline-flex cursor-pointer items-center justify-center rounded-md border border-transparent px-3 py-1 text-center font-sans text-sm leading-normal text-accent underline transition-[background-color,border-color,color] outline-none hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid"
    >
      {props.children}
    </Link>
  )
}
