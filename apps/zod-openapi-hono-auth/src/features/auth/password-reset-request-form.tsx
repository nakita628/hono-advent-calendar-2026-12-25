import { useState } from 'react'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Button, PageLink } from '@/components/button'
import { TextField } from '@/components/text-field'
import { usePostPasswordResets } from '@/hooks'

/**
 * パスワードの再設定を頼むフォーム。アカウントのメールアドレスを聞く。
 *
 * サーバーがリンクを送るのは、そのアドレスにパスワードでログインするアカウントがあるときだけ。
 * 応答はどちらの場合も同じ。ここに出す文も同じなので、誰がアカウントを持っているかは
 * このフォームからは分からない。
 */
export function PasswordResetRequestForm() {
  const [email, setEmail] = useState('')
  const request = usePostPasswordResets()

  if (request.isSuccess) {
    return (
      <div className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}>
        <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>
          メールを確認してください
        </h1>
        <p className={css({ overflowWrap: 'anywhere', color: 'textMuted' })}>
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
        event.preventDefault()
        request.mutate({ json: { email } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}
    >
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>
        パスワードの再設定
      </h1>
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
