import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import { css } from 'styled-system/css'

import { Button, RouteLink } from '@/components/button'
import { TextField } from '@/components/text-field'
import { getMeQueryOptions, usePostSessionSecondFactor } from '@/hooks'

/**
 * ログインの 2 段階目のフォーム。認証アプリのコードか、リカバリーコードを聞く。
 *
 * 1 段階目（パスワード・GitHub・Google）を通ったことは、HttpOnly の Cookie（2 段階目のトークン）
 * が表す。Cookie はブラウザが自動で送るので、ページが足すのはコードだけ。応答はログインした
 * ユーザーなので、そのまま `GET /api/me` のキャッシュに入れる。
 */
export function SecondFactorForm() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const verify = usePostSessionSecondFactor({
    mutation: {
      onSuccess: (user) => {
        queryClient.setQueryData(getMeQueryOptions().queryKey, user)
        return navigate({ to: '/', replace: true })
      },
    },
  })
  const status: unknown =
    verify.error instanceof DetailedError ? verify.error.statusCode : undefined

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        verify.mutate({ json: { code }, cookie: {} })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}
    >
      <h1 className={css({ fontSize: '2xl', fontWeight: 'bold' })}>2 段階認証</h1>
      <p className={css({ color: 'gray.600' })}>
        認証アプリの 6 桁のコードか、リカバリーコードを入力してください。
      </p>
      <TextField
        label="コード"
        required
        maxLength={19}
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => {
          setCode(event.target.value)
        }}
      />
      {verify.isError && (
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          {status === 401 &&
            'コードが違うか、ログインの期限が切れています。もう一度入力するか、ログインし直してください。'}
          {status === 429 &&
            'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。'}
          {status !== 401 &&
            status !== 429 &&
            'ログインできませんでした。コードを確認してください。'}
        </p>
      )}
      <Button type="submit" disabled={verify.isPending}>
        確認
      </Button>
      <RouteLink to="/" variant="link">
        ログインに戻る
      </RouteLink>
    </form>
  )
}
