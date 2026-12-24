import type { ReactNode } from 'react'
import { css } from 'styled-system/css'

type SectionProps = {
  /** 枠の見出し */
  readonly title: string
  /** 枠の中身 */
  readonly children: ReactNode
}

/**
 * カードの中の、見出しを持つ一区切り。アカウントの 2 段階認証の設定と、ログイン中の端末の一覧に使う。
 * 見出しは `<h2>` で、ページの `<h1>` の下に来る。
 */
export function Section(props: SectionProps) {
  return (
    <section
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: 'md',
        rounded: 'md',
        borderWidth: '1px',
        borderColor: 'border',
        p: 'lg',
      })}
    >
      <h2 className={css({ fontSize: 'md', fontWeight: 'bold', lineHeight: 1.25 })}>
        {props.title}
      </h2>
      {props.children}
    </section>
  )
}
