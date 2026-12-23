import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'

import { colors, radius, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  card: {
    padding: { default: space.xxl, '@media (max-width: 480px)': space.xl },
    borderColor: colors.border,
    borderRadius: radius.lg,
    borderStyle: 'solid',
    borderWidth: 1,
    backgroundColor: colors.surface,
    boxShadow: `0 1px 2px ${colors.shadow}, 0 12px 32px ${colors.shadow}`,
    maxWidth: 400,
    width: '100%',
  },
})

/** どのページも中身を載せるカード。ページの `<main>` でもあり、各ルートはちょうど 1 つ描画する。 */
export function Card(props: { readonly children: ReactNode }) {
  return <main {...stylex.props(styles.card)}>{props.children}</main>
}
