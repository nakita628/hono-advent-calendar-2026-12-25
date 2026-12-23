import * as stylex from '@stylexjs/stylex'
import { resolveValue, Toaster as HotToaster } from 'react-hot-toast'

import { colors, font, radius, space } from '@/styles/tokens.stylex'

// トーストは下の端から出てきて、同じように消える。
const enter = stylex.keyframes({
  from: { opacity: 0, transform: 'translateY(12px) scale(0.96)' },
  to: { opacity: 1, transform: 'translateY(0) scale(1)' },
})

const leave = stylex.keyframes({
  from: { opacity: 1, transform: 'translateY(0) scale(1)' },
  to: { opacity: 0, transform: 'translateY(12px) scale(0.96)' },
})

const styles = stylex.create({
  toast: {
    borderColor: colors.border,
    borderRadius: radius.md,
    borderStyle: 'solid',
    borderWidth: 1,
    gap: space.sm,
    paddingBlock: space.md,
    paddingInline: space.lg,
    alignItems: 'flex-start',
    animationFillMode: 'forwards',
    animationTimingFunction: 'cubic-bezier(0.21, 1.02, 0.73, 1)',
    backgroundColor: colors.surface,
    boxShadow: `0 8px 24px ${colors.shadow}`,
    color: colors.text,
    display: 'flex',
    fontFamily: font.sans,
    fontSize: font.sm,
    lineHeight: 1.5,
    maxWidth: 360,
  },
  entering: {
    animationDuration: '250ms',
    animationName: { default: enter, '@media (prefers-reduced-motion: reduce)': 'none' },
  },
  leaving: {
    animationDuration: '200ms',
    animationName: { default: leave, '@media (prefers-reduced-motion: reduce)': 'none' },
    opacity: { default: null, '@media (prefers-reduced-motion: reduce)': 0 },
  },
  icon: {
    borderRadius: radius.full,
    alignItems: 'center',
    display: 'inline-flex',
    flexShrink: 0,
    fontSize: '0.75rem',
    fontWeight: 700,
    justifyContent: 'center',
    lineHeight: 1,
    height: 20,
    width: 20,
  },
  success: {
    backgroundColor: colors.success,
    color: colors.surface,
  },
  error: {
    backgroundColor: colors.danger,
    color: colors.onDanger,
  },
  message: {
    flexGrow: 1,
    minWidth: 0,
  },
})

/**
 * react-hot-toast のトーストを表示する場所。キュー・タイマー・重ね方はライブラリに任せ、トーストは
 * ここで StyleX で描く。ページのほかの部分と同じく、デザイントークンと配色に従う。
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
        <div {...stylex.props(styles.toast, toast.visible ? styles.entering : styles.leaving)}>
          {toast.type === 'success' && (
            <span aria-hidden="true" {...stylex.props(styles.icon, styles.success)}>
              ✓
            </span>
          )}
          {toast.type === 'error' && (
            <span aria-hidden="true" {...stylex.props(styles.icon, styles.error)}>
              !
            </span>
          )}
          <div {...toast.ariaProps} {...stylex.props(styles.message)}>
            {resolveValue(toast.message, toast)}
          </div>
        </div>
      )}
    </HotToaster>
  )
}
