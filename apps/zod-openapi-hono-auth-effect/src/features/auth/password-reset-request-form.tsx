import { Link } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'

import { TextField } from '@/components/text-field'
import { usePostPasswordResets } from '@/hooks'

/**
 * パスワードの再設定を頼むフォーム。アカウントのメールアドレスを聞く。
 *
 * サーバーがリンクを送るのは、そのアドレスにパスワードでログインするアカウントがあるときだけ。
 * 応答はどちらの場合も同じ。ここに出す文も同じなので、誰がアカウントを持っているかはこの
 * フォームからは分からない。
 */
export function PasswordResetRequestForm() {
  const { register, handleSubmit } = useForm({ defaultValues: { email: '' } })
  const request = usePostPasswordResets()

  if (request.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">メールを確認してください</h1>
        <p className="text-gray-600">
          {request.variables.json.email}{' '}
          にパスワードでログインするアカウントがあれば、新しいパスワードを設定するリンクをメールで送りました。
        </p>
        <Link to="/" className="text-sm text-orange-600 underline">
          ログインに戻る
        </Link>
      </div>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit((json) => {
          request.mutate({ json })
        })(event)
      }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-2xl font-bold">パスワードの再設定</h1>
      <TextField
        {...register('email')}
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
      />
      {request.isError && (
        <p role="alert" className="text-sm text-red-600">
          メールを送れませんでした。メールアドレスを確認してください。
        </p>
      )}
      <button
        type="submit"
        disabled={request.isPending}
        className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        再設定のメールを送る
      </button>
      <Link to="/" className="text-sm text-orange-600 underline">
        ログインに戻る
      </Link>
    </form>
  )
}
