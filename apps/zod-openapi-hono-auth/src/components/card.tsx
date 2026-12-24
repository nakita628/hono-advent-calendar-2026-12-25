import type { ReactNode } from 'react'
import { css } from 'styled-system/css'

type CardProps = {
  /** カードの中身 */
  readonly children: ReactNode
}

/** どのページも中身を載せるカード。ページの `<main>` でもあり、各ルートはちょうど 1 つ描画する。 */
export function Card(props: CardProps) {
  return (
    <main
      className={css({
        w: '100%',
        maxW: '400px',
        rounded: 'lg',
        borderWidth: '1px',
        borderColor: 'border',
        bg: 'surface',
        p: 'xxl',
        boxShadow: 'card',
        '@media (max-width: 480px)': { p: 'xl' },
      })}
    >
      {props.children}
    </main>
  )
}
