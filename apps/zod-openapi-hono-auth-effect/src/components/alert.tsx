import type { ReactNode } from 'react'

/**
 * 失敗を伝えるメッセージ。`role="alert"` を付けると、表示と同時にスクリーンリーダーが読み上げる。
 */
export function Alert(props: { readonly children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-sm border-s-3 border-danger bg-danger-subtle px-3 py-2 text-sm text-danger"
    >
      {props.children}
    </p>
  )
}
