import * as stylex from '@stylexjs/stylex'
import { useForm } from 'react-hook-form'

import { Alert } from '@/components/alert'
import { Button, PageLink } from '@/components/button'
import { TextField } from '@/components/text-field'
import { usePostPasswordResets } from '@/hooks'
import { colors, font, space } from '@/styles/tokens.stylex'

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
  text: {
    color: colors.textMuted,
    // メールアドレスは 254 文字まであり、折り返せる空白が無い。
    overflowWrap: 'anywhere',
  },
})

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
      <div {...stylex.props(styles.form)}>
        <h1 {...stylex.props(styles.title)}>メールを確認してください</h1>
        <p {...stylex.props(styles.text)}>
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
      {...stylex.props(styles.form)}
    >
      <h1 {...stylex.props(styles.title)}>パスワードの再設定</h1>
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
