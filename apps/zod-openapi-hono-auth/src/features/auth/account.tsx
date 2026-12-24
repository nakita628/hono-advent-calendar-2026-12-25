import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { css } from 'styled-system/css'

import { Button } from '@/components/button'
import { Devices } from '@/features/auth/devices'
import { TwoStepVerification } from '@/features/auth/two-step-verification'
import { getMeKey, useDeleteMe, useDeleteSession } from '@/hooks'

// 確認は一度に 1 つ。同じ id のトーストは、すでに開いているものを置き換える。
const CONFIRM_LEAVE_TOAST = 'confirm-leave'

type AccountProps = {
  /** ログイン中のユーザーの表示名 */
  readonly name: string
  /** ログイン中のユーザーのメールアドレス */
  readonly email: string
  /** 2 段階認証が有効か */
  readonly totpEnabled: boolean
}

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
export function Account(props: AccountProps) {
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
    <div className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}>
      {/* 名前は 50 文字まであり、折り返せる空白が無いこともある。 */}
      <h1
        className={css({
          overflowWrap: 'anywhere',
          fontSize: 'xl',
          fontWeight: 'bold',
          lineHeight: 1.25,
        })}
      >
        ようこそ、{props.name} さん
      </h1>
      <p className={css({ overflowWrap: 'anywhere', color: 'textMuted' })}>{props.email}</p>
      <TwoStepVerification totpEnabled={props.totpEnabled} />
      <Devices />
      <Button
        disabled={isPending}
        onClick={() => {
          toast.dismiss(CONFIRM_LEAVE_TOAST)
          logout.mutate({ cookie: {} })
        }}
      >
        ログアウト
      </Button>
      <Button
        variant="dangerLink"
        size="small"
        disabled={isPending}
        onClick={() => {
          toast(
            (confirmation) => (
              <div className={css({ display: 'flex', flexDirection: 'column', gap: 'md' })}>
                <p>退会すると元に戻せません。退会しますか？</p>
                <div className={css({ display: 'flex', justifyContent: 'flex-end', gap: 'sm' })}>
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => {
                      toast.dismiss(confirmation.id)
                    }}
                  >
                    キャンセル
                  </Button>
                  <Button
                    variant="danger"
                    size="small"
                    onClick={() => {
                      toast.dismiss(confirmation.id)
                      leave.mutate()
                    }}
                  >
                    退会する
                  </Button>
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
      >
        退会
      </Button>
    </div>
  )
}
