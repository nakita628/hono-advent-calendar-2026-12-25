import { resolveValue, Toaster as HotToaster } from 'react-hot-toast'
import { css, cva } from 'styled-system/css'

const card = cva({
  base: {
    display: 'flex',
    maxW: '360px',
    alignItems: 'flex-start',
    gap: 'sm',
    rounded: 'md',
    borderWidth: '1px',
    borderColor: 'border',
    bg: 'surface',
    px: 'lg',
    py: 'md',
    fontFamily: 'sans',
    fontSize: 'sm',
    lineHeight: 1.5,
    color: 'text',
    boxShadow: 'toast',
    animationFillMode: 'forwards',
    animationTimingFunction: 'cubic-bezier(0.21, 1.02, 0.73, 1)',
  },
  variants: {
    visible: {
      true: {
        animationName: { base: 'toastEnter', _motionReduce: 'none' },
        animationDuration: '250ms',
      },
      false: {
        opacity: { _motionReduce: 0 },
        animationName: { base: 'toastLeave', _motionReduce: 'none' },
        animationDuration: '200ms',
      },
    },
  },
})

const icon = cva({
  base: {
    display: 'inline-flex',
    w: '20px',
    h: '20px',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    rounded: 'full',
    fontSize: '0.75rem',
    fontWeight: 'bold',
    lineHeight: 1,
  },
  variants: {
    type: {
      success: { bg: 'success', color: 'surface' },
      error: { bg: 'danger', color: 'onDanger' },
    },
  },
})

/**
 * react-hot-toast のトーストを表示する場所。キュー・タイマー・重ね方はライブラリに任せ、トーストは
 * ここで描く。ページのほかの部分と同じく、デザイントークンと配色に従う。
 *
 * トーストは画面の下に出す。カードが上にあるので、上に出すとタイトルを隠してしまう。
 *
 * `toast.ariaProps`（`role="status"`、確認のトーストでは `role="alert"`）は、ライブラリの標準の
 * トーストと同じく、メッセージに付ける。
 */
export function Toaster() {
  return (
    <HotToaster position="bottom-center">
      {(toast) => (
        <div className={card({ visible: toast.visible })}>
          {toast.type === 'success' && (
            <span aria-hidden="true" className={icon({ type: 'success' })}>
              ✓
            </span>
          )}
          {toast.type === 'error' && (
            <span aria-hidden="true" className={icon({ type: 'error' })}>
              !
            </span>
          )}
          <div {...toast.ariaProps} className={css({ minW: 0, flexGrow: 1 })}>
            {resolveValue(toast.message, toast)}
          </div>
        </div>
      )}
    </HotToaster>
  )
}
