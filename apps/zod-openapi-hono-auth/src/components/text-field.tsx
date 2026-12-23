import type { ComponentProps } from 'react'
import { css } from 'styled-system/css'

type TextFieldProps = Omit<ComponentProps<'input'>, 'className'> & {
  /** 入力欄の上に表示するテキスト */
  readonly label: string
}

/** ラベル付きの入力欄。 */
export function TextField({ label, ...props }: TextFieldProps) {
  return (
    <label className={css({ display: 'flex', flexDirection: 'column', gap: '1' })}>
      <span className={css({ fontSize: 'sm' })}>{label}</span>
      <input
        {...props}
        className={css({
          rounded: 'md',
          borderWidth: '1px',
          borderColor: 'gray.300',
          px: '3',
          py: '2',
        })}
      />
    </label>
  )
}
