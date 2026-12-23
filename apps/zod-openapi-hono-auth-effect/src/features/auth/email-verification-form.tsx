import { useForm } from 'react-hook-form'

import { TextField } from '@/components/text-field'
import { usePostEmailVerifications } from '@/hooks'

/**
 * 登録の最初のフォーム。メールアドレスだけを聞く。
 *
 * サーバーがアドレスにリンクを送り、名前とパスワードはリンク先のページ（`/signup`）で決める。
 * サーバーの応答は、そのアドレスにアカウントがあってもなくても同じ。このフォームも、メールを送った
 * ことだけを伝える。
 */
export function EmailVerificationForm() {
  const { register, handleSubmit } = useForm({ defaultValues: { email: '' } })
  const start = usePostEmailVerifications()

  if (start.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">メールを確認してください</h1>
        <p className="text-gray-600">
          {start.variables.json.email}{' '}
          にメールを送りました。メールのリンクを開いて、登録を完了してください。
        </p>
      </div>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit((json) => {
          start.mutate({ json })
        })(event)
      }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-2xl font-bold">登録</h1>
      <TextField
        {...register('email')}
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
      />
      {start.isError && (
        <p role="alert" className="text-sm text-red-600">
          メールを送れませんでした。メールアドレスを確認してください。
        </p>
      )}
      <button
        type="submit"
        disabled={start.isPending}
        className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        登録のメールを送る
      </button>
    </form>
  )
}
