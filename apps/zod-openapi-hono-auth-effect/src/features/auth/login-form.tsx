import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'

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
  const { register, handleSubmit } = useForm({ defaultValues: { email: '', password: '' } })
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
        void handleSubmit((json) => {
          login.mutate({ json })
        })(event)
      }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-2xl font-bold">ログイン</h1>
      <TextField
        {...register('email')}
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
      />
      <TextField
        {...register('password')}
        label="パスワード"
        type="password"
        required
        maxLength={72}
        autoComplete="current-password"
      />
      {login.isError && (
        <p role="alert" className="text-sm text-red-600">
          {status === 429
            ? 'ログインの試行が多すぎます。1 分ほど待ってからやり直してください。'
            : 'ログインできませんでした。メールアドレスとパスワードを確認してください。'}
        </p>
      )}
      <button
        type="submit"
        disabled={login.isPending}
        className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        ログイン
      </button>
      <Link to="/forgot-password" className="text-sm text-orange-600 underline">
        パスワードを忘れた方はこちら
      </Link>
    </form>
  )
}
