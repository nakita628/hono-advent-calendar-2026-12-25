import { resolveValue, Toaster as HotToaster } from 'react-hot-toast'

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
        <div
          className={`flex max-w-90 items-start gap-2 rounded-md border border-border bg-surface px-4 py-3 font-sans text-sm leading-normal text-text shadow-toast motion-reduce:animate-none ${toast.visible ? 'animate-toast-enter' : 'animate-toast-leave motion-reduce:opacity-0'}`}
        >
          {toast.type === 'success' && (
            <span
              aria-hidden="true"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-[0.75rem] leading-none font-bold text-surface"
            >
              ✓
            </span>
          )}
          {toast.type === 'error' && (
            <span
              aria-hidden="true"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-danger text-[0.75rem] leading-none font-bold text-on-danger"
            >
              !
            </span>
          )}
          <div {...toast.ariaProps} className="min-w-0 grow">
            {resolveValue(toast.message, toast)}
          </div>
        </div>
      )}
    </HotToaster>
  )
}
