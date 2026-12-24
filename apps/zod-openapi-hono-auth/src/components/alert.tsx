import type { ReactNode } from 'react'
import { css } from 'styled-system/css'

type AlertProps = {
  /** 何に失敗したか */
  readonly children: ReactNode
}

/**
 * 失敗を伝えるメッセージ。`role="alert"` を付けると、表示と同時にスクリーンリーダーが読み上げる。
 */
export function Alert(props: AlertProps) {
  return (
    <p
      role="alert"
      className={css({
        rounded: 'sm',
        borderColor: 'danger',
        borderInlineStartWidth: '3px',
        bg: 'dangerSubtle',
        px: 'md',
        py: 'sm',
        fontSize: 'sm',
        color: 'danger',
      })}
    >
      {props.children}
    </p>
  )
}
