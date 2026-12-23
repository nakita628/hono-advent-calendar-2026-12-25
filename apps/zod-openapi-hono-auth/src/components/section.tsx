import type { ReactNode } from 'react'
import { css } from 'styled-system/css'

type SectionProps = {
  /** 枠の見出し */
  readonly title: string
  /** 枠の中身 */
  readonly children: ReactNode
}

/** 見出し付きの枠。ページの中の 1 つのまとまり。 */
export function Section(props: SectionProps) {
  return (
    <section
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '3',
        rounded: 'md',
        borderWidth: '1px',
        borderColor: 'gray.300',
        p: '4',
      })}
    >
      <h2 className={css({ fontWeight: 'bold' })}>{props.title}</h2>
      {props.children}
    </section>
  )
}
