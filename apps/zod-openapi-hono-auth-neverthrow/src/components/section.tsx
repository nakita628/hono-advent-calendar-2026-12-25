import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'

import { colors, font, radius, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  section: {
    padding: space.lg,
    borderColor: colors.border,
    borderRadius: radius.md,
    borderStyle: 'solid',
    borderWidth: 1,
    gap: space.md,
    display: 'flex',
    flexDirection: 'column',
  },
  title: {
    fontSize: font.md,
    fontWeight: 700,
    lineHeight: 1.25,
  },
})

/**
 * カードの中の、見出しを持つ一区切り。アカウントの 2 段階認証の設定と、ログイン中の端末の一覧に使う。
 * 見出しは `<h2>` で、ページの `<h1>` の下に来る。
 */
export function Section(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section {...stylex.props(styles.section)}>
      <h2 {...stylex.props(styles.title)}>{props.title}</h2>
      {props.children}
    </section>
  )
}
