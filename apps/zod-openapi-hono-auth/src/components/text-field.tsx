import type { ComponentProps } from 'react'
import { css } from 'styled-system/css'

type TextFieldProps = Omit<ComponentProps<'input'>, 'className' | 'style'> & {
  /** 入力欄の上に表示するテキスト */
  readonly label: string
}

/**
 * ラベル付きのテキスト入力。ラベルが入力欄を包んでいるので、文字を押すと入力欄にフォーカスが移り、
 * 2 つをつなぐ `id` も要らない。
 */
export function TextField({ label, ...props }: TextFieldProps) {
  return (
    <label className={css({ display: 'flex', flexDirection: 'column', gap: 'xs' })}>
      <span className={css({ fontSize: 'sm', fontWeight: 600, color: 'text' })}>{label}</span>
      <input
        {...props}
        className={css({
          w: '100%',
          rounded: 'md',
          borderWidth: '1px',
          borderColor: { base: 'borderStrong', _hover: 'text', _focusVisible: 'focus' },
          bg: 'surface',
          px: 'md',
          py: 'sm',
          fontFamily: 'sans',
          fontSize: 'md',
          color: 'text',
          outlineWidth: '2px',
          outlineStyle: { base: 'none', _focusVisible: 'solid' },
          outlineColor: 'focus',
          transitionDuration: '120ms',
          transitionProperty: 'border-color',
        })}
      />
    </label>
  )
}
