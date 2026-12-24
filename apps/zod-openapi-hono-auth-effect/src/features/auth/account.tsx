import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'

import { Devices } from '@/features/auth/devices'
import { TwoStepVerification } from '@/features/auth/two-step-verification'
import { getMeKey, useDeleteMe, useDeleteSession } from '@/hooks'

// 確認は一度に 1 つ。同じ id のトーストは、すでに開いているものを置き換える。
const CONFIRM_LEAVE_TOAST = 'confirm-leave'

/**
 * ログイン中のユーザーのアカウント。2 段階認証の設定、ログイン中の端末の一覧と、ログアウトと退会の
 * ボタンを持つ。
 *
 * ログアウトと退会の後は、どちらもサーバーが Cookie を消しているので、ページは `GET /api/me` を
 * 取り直す。返ってきた 401 でフォームが表示される。
 *
 * 退会は取り消せないので、先に確認する。確認は、答えるまで残るトーストで、`window.confirm` の
 * 代わり。ブラウザのダイアログはタブ全体を止めるうえ、見た目を変えられない。ただしトーストは
 * モーダルではないので、開いている間もページのほかの部分は使える。
 */
export function Account(props: {
  readonly name: string
  readonly email: string
  readonly totpEnabled: boolean
}) {
  const queryClient = useQueryClient()
  const logout = useDeleteSession({
    mutation: {
      onSuccess: () => queryClient.resetQueries({ queryKey: getMeKey() }),
      onError: () => {
        toast.error('ログアウトできませんでした。もう一度お試しください。')
      },
    },
  })
  const leave = useDeleteMe({
    mutation: {
      onSuccess: () => {
        toast.success('退会しました。')
        return queryClient.resetQueries({ queryKey: getMeKey() })
      },
      onError: () => {
        toast.error('退会できませんでした。もう一度お試しください。')
      },
    },
  })
  const isPending = logout.isPending || leave.isPending

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">ようこそ、{props.name} さん</h1>
      <p className="text-gray-600">{props.email}</p>
      <TwoStepVerification totpEnabled={props.totpEnabled} />
      <Devices />
      <button
        type="button"
        disabled={isPending}
        onClick={() => {
          toast.dismiss(CONFIRM_LEAVE_TOAST)
          logout.mutate({ cookie: {} })
        }}
        className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        ログアウト
      </button>
      <button
        type="button"
        disabled={isPending}
        onClick={() => {
          toast(
            (confirmation) => (
              <div className="flex flex-col gap-3">
                <p>退会すると元に戻せません。退会しますか？</p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      toast.dismiss(confirmation.id)
                    }}
                    className="rounded border border-gray-300 px-3 py-1 text-sm"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toast.dismiss(confirmation.id)
                      leave.mutate()
                    }}
                    className="rounded bg-red-600 px-3 py-1 text-sm font-bold text-white"
                  >
                    退会する
                  </button>
                </div>
              </div>
            ),
            {
              id: CONFIRM_LEAVE_TOAST,
              duration: Infinity,
              ariaProps: { role: 'alert', 'aria-live': 'assertive' },
            },
          )
        }}
        className="text-sm text-red-600 underline disabled:opacity-50"
      >
        退会
      </button>
    </div>
  )
}
