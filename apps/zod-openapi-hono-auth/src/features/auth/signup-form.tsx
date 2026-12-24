import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import toast from 'react-hot-toast'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { TextField } from '@/components/text-field'
import { getMeQueryOptions, usePostUsers } from '@/hooks'

type SignupFormProps = {
  /** 登録のメールのリンクにあったトークン */
  readonly token: string
}

/**
 * 登録を終えるフォーム。メールのリンク先のページで、名前とパスワードを決める。
 *
 * メールアドレスはもう聞かない。リンクのトークンがアドレスを表す。登録すると同時にログインする。
 * 応答は登録したユーザー（トークンは HttpOnly の Cookie に入る）なので、そのまま `GET /api/me`
 * のキャッシュに入れてトップページへ移る。トークンの付いたこのページは、ブラウザの履歴に
 * 残さない。
 */
export function SignupForm(props: SignupFormProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const signup = usePostUsers({
    mutation: {
      onSuccess: (user) => {
        queryClient.setQueryData(getMeQueryOptions().queryKey, user)
        toast.success('アカウントを作成しました。')
        return navigate({ to: '/', replace: true })
      },
    },
  })
  const status: unknown =
    signup.error instanceof DetailedError ? signup.error.statusCode : undefined

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        signup.mutate({ json: { token: props.token, name, password } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}
    >
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>
        登録を完了する
      </h1>
      <TextField
        label="名前"
        required
        maxLength={50}
        autoComplete="name"
        value={name}
        onChange={(event) => {
          setName(event.target.value)
        }}
      />
      <TextField
        label="パスワード（8文字以上）"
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
      {signup.isError && (
        <Alert>
          {status === 401 && 'リンクが無効か、期限が切れています。もう一度登録を始めてください。'}
          {status === 409 && 'このメールアドレスはすでに登録されています。'}
          {status !== 401 && status !== 409 && '登録できませんでした。入力内容を確認してください。'}
        </Alert>
      )}
      <Button type="submit" disabled={signup.isPending}>
        登録
      </Button>
    </form>
  )
}
