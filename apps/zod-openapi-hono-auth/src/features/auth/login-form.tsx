import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Button, PageLink } from '@/components/button'
import { TextField } from '@/components/text-field'
import { getMeQueryOptions, usePostSession } from '@/hooks'

/**
 * メールアドレスとパスワードでログインするフォーム。
 *
 * 応答はログインしたユーザー（トークンは HttpOnly の Cookie に入る）なので、そのまま
 * `GET /api/me` のキャッシュに入れる。ページは取り直さずにアカウントを表示する。
 *
 * 2 段階認証が有効なユーザーには、まだ 2 段階目が残っているという応答（202）が返る。誰も
 * ログインしていないので、コードを聞くページ（`/second-factor`）へ進む。
 */
export function LoginForm() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const login = usePostSession({
    mutation: {
      onSuccess: (answer) => {
        if ('secondFactor' in answer) {
          return navigate({ to: '/second-factor' })
        }
        queryClient.setQueryData(getMeQueryOptions().queryKey, answer)
        return undefined
      },
    },
  })
  const status: unknown = login.error instanceof DetailedError ? login.error.statusCode : undefined

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        login.mutate({ json: { email, password } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}
    >
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>ログイン</h1>
      <TextField
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value)
        }}
      />
      <TextField
        label="パスワード"
        type="password"
        required
        maxLength={72}
        autoComplete="current-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
        }}
      />
      {login.isError && (
        <Alert>
          {status === 429
            ? 'ログインの試行が多すぎます。1 分ほど待ってからやり直してください。'
            : 'ログインできませんでした。メールアドレスとパスワードを確認してください。'}
        </Alert>
      )}
      <Button type="submit" disabled={login.isPending}>
        ログイン
      </Button>
      <PageLink to="/forgot-password">パスワードを忘れた方はこちら</PageLink>
    </form>
  )
}
