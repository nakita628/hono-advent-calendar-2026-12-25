import { useState } from 'react'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { TextField } from '@/components/text-field'
import { usePostEmailVerifications } from '@/hooks'

/**
 * 登録の最初のフォーム。メールアドレスだけを聞く。
 *
 * サーバーがアドレスにリンクを送り、名前とパスワードはリンク先のページ（`/signup`）で決める。
 * サーバーの応答は、そのアドレスにアカウントがあってもなくても同じ。このフォームも、メールを
 * 送ったことだけを伝える。
 */
export function EmailVerificationForm() {
  const [email, setEmail] = useState('')
  const start = usePostEmailVerifications()

  if (start.isSuccess) {
    return (
      <div className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}>
        <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>
          メールを確認してください
        </h1>
        <p className={css({ overflowWrap: 'anywhere', color: 'textMuted' })}>
          {start.variables.json.email}{' '}
          にメールを送りました。メールのリンクを開いて、登録を完了してください。
        </p>
      </div>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        start.mutate({ json: { email } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}
    >
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>登録</h1>
      <TextField
        label="メールアドレス"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value)
        }}
      />
      {start.isError && <Alert>メールを送れませんでした。メールアドレスを確認してください。</Alert>}
      <Button type="submit" disabled={start.isPending}>
        登録のメールを送る
      </Button>
    </form>
  )
}
