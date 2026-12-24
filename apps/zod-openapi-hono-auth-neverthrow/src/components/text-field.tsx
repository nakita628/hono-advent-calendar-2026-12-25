import * as stylex from '@stylexjs/stylex'
import type { ComponentProps } from 'react'

import { colors, font, radius, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  field: {
    gap: space.xs,
    display: 'flex',
    flexDirection: 'column',
  },
  label: {
    color: colors.text,
    fontSize: font.sm,
    fontWeight: 600,
  },
  input: {
    borderColor: {
      default: colors.borderStrong,
      ':focus-visible': colors.focus,
      // 入力中は、ポインターが乗っていてもフォーカスの色にする。
      ':hover': { default: colors.text, ':focus-visible': colors.focus },
    },
    borderRadius: radius.md,
    borderStyle: 'solid',
    borderWidth: 1,
    paddingBlock: space.sm,
    paddingInline: space.md,
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: font.sans,
    fontSize: font.md,
    outlineColor: colors.focus,
    outlineOffset: 0,
    outlineStyle: { default: 'none', ':focus-visible': 'solid' },
    outlineWidth: 2,
    transitionDuration: '120ms',
    transitionProperty: 'border-color',
    width: '100%',
  },
})

/**
 * ラベル付きのテキスト入力。ラベルが入力欄を包んでいるので、文字を押すと入力欄にフォーカスが移り、
 * 2 つをつなぐ `id` も要らない。
 */
export function TextField({
  label,
  ...props
}: Omit<ComponentProps<'input'>, 'className' | 'style'> & { readonly label: string }) {
  return (
    <label {...stylex.props(styles.field)}>
      <span {...stylex.props(styles.label)}>{label}</span>
      <input {...props} {...stylex.props(styles.input)} />
    </label>
  )
}
