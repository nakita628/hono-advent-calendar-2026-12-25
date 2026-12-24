import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { TextField } from '@/components/text-field'
import { PageLink } from '@/features/auth/page-link'
import { getMeQueryOptions, usePostSessionSecondFactor } from '@/hooks'

/**
 * ログインの 2 段階目のフォーム。認証アプリのコードか、リカバリーコードを聞く。
 *
 * 1 段階目（パスワード・GitHub・Google）を通ったことは、HttpOnly の Cookie（2 段階目のトークン）が
 * 表す。Cookie はブラウザが自動で送るので、ページが足すのはコードだけ。応答はログインした
 * ユーザーなので、そのまま `GET /api/me` のキャッシュに入れる。
 */
export function SecondFactorForm() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { register, handleSubmit } = useForm({ defaultValues: { code: '' } })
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
        void handleSubmit((json) => {
          verify.mutate({ json, cookie: {} })
        })(event)
      }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-xl leading-tight font-bold">2 段階認証</h1>
      <p className="text-text-muted">
        認証アプリの 6 桁のコードか、リカバリーコードを入力してください。
      </p>
      <TextField
        {...register('code')}
        label="コード"
        required
        maxLength={19}
        autoComplete="one-time-code"
      />
      {verify.isError && (
        <Alert>
          {status === 401 &&
            'コードが違うか、ログインの期限が切れています。もう一度入力するか、ログインし直してください。'}
          {status === 429 &&
            'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。'}
          {status !== 401 &&
            status !== 429 &&
            'ログインできませんでした。コードを確認してください。'}
        </Alert>
      )}
      <Button type="submit" disabled={verify.isPending}>
        確認
      </Button>
      <PageLink to="/">ログインに戻る</PageLink>
    </form>
  )
}
