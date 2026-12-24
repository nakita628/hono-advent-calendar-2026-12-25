import { useForm } from 'react-hook-form'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { TextField } from '@/components/text-field'
import { PageLink } from '@/features/auth/page-link'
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
        <h1 className="text-xl leading-tight font-bold">メールを確認してください</h1>
        <p className="wrap-anywhere text-text-muted">
          {request.variables.json.email}{' '}
          にパスワードでログインするアカウントがあれば、新しいパスワードを設定するリンクをメールで送りました。
        </p>
        <PageLink to="/">ログインに戻る</PageLink>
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
      <h1 className="text-xl leading-tight font-bold">パスワードの再設定</h1>
      <TextField
        {...register('email')}
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
      />
      {request.isError && (
        <Alert>メールを送れませんでした。メールアドレスを確認してください。</Alert>
      )}
      <Button type="submit" disabled={request.isPending}>
        再設定のメールを送る
      </Button>
      <PageLink to="/">ログインに戻る</PageLink>
    </form>
  )
}
