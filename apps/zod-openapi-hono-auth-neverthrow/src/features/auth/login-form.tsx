import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'

import { Alert } from '@/components/alert'
import { Button, PageLink } from '@/components/button'
import { TextField } from '@/components/text-field'
import { getMeQueryOptions, usePostSession } from '@/hooks'
import { font, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  form: {
    gap: space.lg,
    display: 'flex',
    flexDirection: 'column',
  },
  title: {
    fontSize: font.xl,
    fontWeight: 700,
    lineHeight: 1.25,
  },
})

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
      {...stylex.props(styles.form)}
    >
      <h1 {...stylex.props(styles.title)}>ログイン</h1>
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
