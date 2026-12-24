import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'

import { Button } from '@/components/button'
import { Devices } from '@/features/auth/devices'
import { TwoStepVerification } from '@/features/auth/two-step-verification'
import { getMeKey, useDeleteMe, useDeleteSession } from '@/hooks'
import { colors, font, space } from '@/styles/tokens.stylex'

// 確認は一度に 1 つ。同じ id のトーストは、すでに開いているものを置き換える。
const CONFIRM_LEAVE_TOAST = 'confirm-leave'

const styles = stylex.create({
  stack: {
    gap: space.lg,
    display: 'flex',
    flexDirection: 'column',
  },
  title: {
    fontSize: font.xl,
    fontWeight: 700,
    lineHeight: 1.25,
    // 名前は 50 文字まであり、折り返せる空白が無いこともある。
    overflowWrap: 'anywhere',
  },
  email: {
    color: colors.textMuted,
    overflowWrap: 'anywhere',
  },
  confirmation: {
    gap: space.md,
    display: 'flex',
    flexDirection: 'column',
  },
  actions: {
    gap: space.sm,
    display: 'flex',
    justifyContent: 'flex-end',
  },
})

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
    <div {...stylex.props(styles.stack)}>
      <h1 {...stylex.props(styles.title)}>ようこそ、{props.name} さん</h1>
      <p {...stylex.props(styles.email)}>{props.email}</p>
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
              <div {...stylex.props(styles.confirmation)}>
                <p>退会すると元に戻せません。退会しますか？</p>
                <div {...stylex.props(styles.actions)}>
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
