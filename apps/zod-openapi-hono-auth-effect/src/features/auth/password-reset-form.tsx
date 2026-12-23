import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'
import toast from 'react-hot-toast'

import { TextField } from '@/components/text-field'
import { getMeKey, usePutPassword } from '@/hooks'

/**
 * 新しいパスワードを設定するフォーム。再設定のメールのリンク先のページに置く。
 *
 * 変更を許すのはリンクのトークンで、使えるのは 1 回だけ。終わっても誰もログインしていない。
 * サーバーがアカウントのログインをすべて終わらせ、このブラウザの Cookie も消しているので、ページは
 * ログインフォームに戻る。
 */
export function PasswordResetForm(props: { readonly token: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { register, handleSubmit } = useForm({ defaultValues: { password: '' } })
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
        void handleSubmit((fields) => {
          reset.mutate({ json: { token: props.token, password: fields.password } })
        })(event)
      }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-2xl font-bold">新しいパスワード</h1>
      <TextField
        {...register('password')}
        label="新しいパスワード（8文字以上）"
        type="password"
        required
        minLength={8}
        maxLength={72}
        autoComplete="new-password"
      />
      {reset.isError && (
        <p role="alert" className="text-sm text-red-600">
          {reset.error instanceof DetailedError && reset.error.statusCode === 401
            ? 'リンクが無効か、期限が切れています。もう一度メールを受け取ってください。'
            : 'パスワードを変更できませんでした。入力内容を確認してください。'}
        </p>
      )}
      <button
        type="submit"
        disabled={reset.isPending}
        className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        パスワードを変更
      </button>
      <Link to="/forgot-password" className="text-sm text-orange-600 underline">
        もう一度メールを受け取る
      </Link>
    </form>
  )
}
