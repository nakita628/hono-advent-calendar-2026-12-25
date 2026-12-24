import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import toast from 'react-hot-toast'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Button, PageLink } from '@/components/button'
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
 * サーバーがアカウントのログインをすべて終わらせ、このブラウザの Cookie も消しているので、ページは
 * ログインフォームに戻る。
 */
export function PasswordResetForm(props: PasswordResetFormProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const reset = usePutPassword({
    mutation: {
      onSuccess: async () => {
        toast.success('パスワードを変更しました。新しいパスワードでログインしてください。')
        await queryClient.resetQueries({ queryKey: getMeKey() })
        return navigate({ to: '/', replace: true })
      },
    },
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        reset.mutate({ json: { token: props.token, password } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}
    >
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>
        新しいパスワード
      </h1>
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
        <Alert>
          {reset.error instanceof DetailedError && reset.error.statusCode === 401
            ? 'リンクが無効か、期限が切れています。もう一度メールを受け取ってください。'
            : 'パスワードを変更できませんでした。入力内容を確認してください。'}
        </Alert>
      )}
      <Button type="submit" disabled={reset.isPending}>
        パスワードを変更
      </Button>
      <PageLink to="/forgot-password">もう一度メールを受け取る</PageLink>
    </form>
  )
}
