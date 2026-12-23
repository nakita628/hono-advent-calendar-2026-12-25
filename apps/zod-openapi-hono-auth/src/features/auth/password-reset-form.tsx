import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import { css } from 'styled-system/css'

import { Button, RouteLink } from '@/components/button'
import { TextField } from '@/components/text-field'
import { getMeKey, usePutPassword } from '@/hooks'

type PasswordResetFormProps = {
  /** 再設定のメールのリンクにあったトークン */
  readonly token: string
}

/**
 * 新しいパスワードを設定するフォーム。再設定のメールのリンク先のページに置く。
 *
 * 変更を許すのはリンクのトークンで、使えるのは 1 回だけ。終わっても誰もログインしていない。
 * サーバーがアカウントのログインをすべて終わらせ、このブラウザの Cookie も消している。
 * `GET /api/me` のキャッシュを捨て、新しいパスワードでのログインへ案内する。
 */
export function PasswordResetForm(props: PasswordResetFormProps) {
  const queryClient = useQueryClient()
  const [password, setPassword] = useState('')
  const reset = usePutPassword({
    mutation: { onSuccess: () => queryClient.resetQueries({ queryKey: getMeKey() }) },
  })

  if (reset.isSuccess) {
    return (
      <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <h1 className={css({ fontSize: '2xl', fontWeight: 'bold' })}>パスワードを変更しました</h1>
        <p className={css({ color: 'gray.600' })}>
          すべての端末からログアウトしました。新しいパスワードでログインしてください。
        </p>
        <RouteLink to="/" replace variant="link">
          ログインへ
        </RouteLink>
      </div>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        reset.mutate({ json: { token: props.token, password } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}
    >
      <h1 className={css({ fontSize: '2xl', fontWeight: 'bold' })}>新しいパスワード</h1>
      <TextField
        label="新しいパスワード（8文字以上）"
        type="password"
        required
        minLength={8}
        maxLength={72}
        autoComplete="new-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
        }}
      />
      {reset.isError && (
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          {reset.error instanceof DetailedError && reset.error.statusCode === 401
            ? 'リンクが無効か、期限が切れています。もう一度メールを受け取ってください。'
            : 'パスワードを変更できませんでした。入力内容を確認してください。'}
        </p>
      )}
      <Button type="submit" disabled={reset.isPending}>
        パスワードを変更
      </Button>
      <RouteLink to="/forgot-password" variant="link">
        もう一度メールを受け取る
      </RouteLink>
    </form>
  )
}
