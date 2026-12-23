import * as stylex from '@stylexjs/stylex'
import { useForm } from 'react-hook-form'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { TextField } from '@/components/text-field'
import { usePostEmailVerifications } from '@/hooks'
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
      <div {...stylex.props(styles.form)}>
        <h1 {...stylex.props(styles.title)}>メールを確認してください</h1>
        <p {...stylex.props(styles.text)}>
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
      {...stylex.props(styles.form)}
    >
      <h1 {...stylex.props(styles.title)}>登録</h1>
      <TextField
        {...register('email')}
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
      />
      {start.isError && <Alert>メールを送れませんでした。メールアドレスを確認してください。</Alert>}
      <Button type="submit" disabled={start.isPending}>
        登録のメールを送る
      </Button>
    </form>
  )
}
