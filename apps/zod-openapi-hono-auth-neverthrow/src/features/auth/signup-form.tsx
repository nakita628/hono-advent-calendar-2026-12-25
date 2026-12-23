import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'
import toast from 'react-hot-toast'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { TextField } from '@/components/text-field'
import { getMeQueryOptions, usePostUsers } from '@/hooks'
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
 * 登録を終えるフォーム。メールのリンク先のページで、名前とパスワードを決める。
 *
 * メールアドレスはもう聞かない。リンクのトークンがアドレスを表す。登録すると同時にログインする。
 * 応答は登録したユーザー（トークンは HttpOnly の Cookie に入る）なので、そのまま `GET /api/me` の
 * キャッシュに入れる。トークンの付いたこのページは、ブラウザの履歴に残さない。
 */
export function SignupForm(props: { readonly token: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { register, handleSubmit } = useForm({ defaultValues: { name: '', password: '' } })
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
        void handleSubmit((fields) => {
          signup.mutate({
            json: { token: props.token, name: fields.name, password: fields.password },
          })
        })(event)
      }}
      {...stylex.props(styles.form)}
    >
      <h1 {...stylex.props(styles.title)}>登録を完了する</h1>
      <TextField {...register('name')} label="名前" required maxLength={50} autoComplete="name" />
      <TextField
        {...register('password')}
        label="パスワード（8文字以上）"
        type="password"
        required
        minLength={8}
        maxLength={72}
        autoComplete="new-password"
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
