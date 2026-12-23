import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'

import { colors, font, radius, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  alert: {
    borderColor: colors.danger,
    borderRadius: radius.sm,
    borderStyle: 'solid',
    borderWidth: 0,
    paddingBlock: space.sm,
    paddingInline: space.md,
    backgroundColor: colors.dangerSubtle,
    borderInlineStartWidth: 3,
    color: colors.danger,
    fontSize: font.sm,
  },
})

/**
 * 失敗を伝えるメッセージ。`role="alert"` を付けると、表示と同時にスクリーンリーダーが読み上げる。
 */
export function Alert(props: { readonly children: ReactNode }) {
  return (
    <p role="alert" {...stylex.props(styles.alert)}>
      {props.children}
    </p>
  )
}
