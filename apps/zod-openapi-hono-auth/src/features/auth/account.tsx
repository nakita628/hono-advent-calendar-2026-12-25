import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { css } from 'styled-system/css'

import { Button } from '@/components/button'
import { Devices } from '@/features/auth/devices'
import { TwoStepVerification } from '@/features/auth/two-step-verification'
import { getMeKey, useDeleteMe, useDeleteSession } from '@/hooks'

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
 * 退会は取り消せないので、先に確認する。ボタンはページ内に確認を開き、その中の「退会する」
 * ボタンだけがリクエストを送る。確認はページのいちばん下に開くので、「キャンセル」にフォーカスを移し、
 * 小さい画面でも見えるところまで動かす。
 */
export function Account(props: AccountProps) {
  const queryClient = useQueryClient()
  const [isConfirmingLeave, setIsConfirmingLeave] = useState(false)
  const logout = useDeleteSession({
    mutation: { onSuccess: () => queryClient.resetQueries({ queryKey: getMeKey() }) },
  })
  const leave = useDeleteMe({
    mutation: { onSuccess: () => queryClient.resetQueries({ queryKey: getMeKey() }) },
  })
  const isPending = logout.isPending || leave.isPending

  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
      <h1 className={css({ fontSize: '2xl', fontWeight: 'bold' })}>ようこそ、{props.name} さん</h1>
      <p className={css({ color: 'gray.600' })}>{props.email}</p>
      <TwoStepVerification totpEnabled={props.totpEnabled} />
      <Devices />
      <Button
        disabled={isPending}
        onClick={() => {
          logout.mutate({ cookie: {} })
        }}
      >
        ログアウト
      </Button>
      {isConfirmingLeave ? (
        <div
          role="alertdialog"
          aria-label="退会"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '3',
            rounded: 'md',
            borderWidth: '1px',
            borderColor: 'red.600',
            p: '4',
          })}
        >
          <p>退会すると元に戻せません。退会しますか？</p>
          <div className={css({ display: 'flex', justifyContent: 'flex-end', gap: '2' })}>
            <Button
              variant="outline"
              autoFocus
              disabled={isPending}
              onClick={() => {
                setIsConfirmingLeave(false)
              }}
            >
              キャンセル
            </Button>
            <Button
              variant="danger"
              disabled={isPending}
              onClick={() => {
                leave.mutate()
              }}
            >
              退会する
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="link"
          disabled={isPending}
          onClick={() => {
            setIsConfirmingLeave(true)
          }}
        >
          退会
        </Button>
      )}
      {(logout.isError || leave.isError) && (
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          {logout.isError
            ? 'ログアウトできませんでした。もう一度お試しください。'
            : '退会できませんでした。もう一度お試しください。'}
        </p>
      )}
    </div>
  )
}
