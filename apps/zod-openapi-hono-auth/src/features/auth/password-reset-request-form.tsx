import { useState } from 'react'
import { css } from 'styled-system/css'

import { Button, RouteLink } from '@/components/button'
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
      <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <h1 className={css({ fontSize: '2xl', fontWeight: 'bold' })}>メールを確認してください</h1>
        <p className={css({ color: 'gray.600' })}>
          {request.variables.json.email}{' '}
          にパスワードでログインするアカウントがあれば、新しいパスワードを設定するリンクをメールで送りました。
        </p>
        <RouteLink to="/" variant="link">
          ログインに戻る
        </RouteLink>
      </div>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        request.mutate({ json: { email } })
      }}
      className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}
    >
      <h1 className={css({ fontSize: '2xl', fontWeight: 'bold' })}>パスワードの再設定</h1>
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
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          メールを送れませんでした。メールアドレスを確認してください。
        </p>
      )}
      <Button type="submit" disabled={request.isPending}>
        再設定のメールを送る
      </Button>
      <RouteLink to="/" variant="link">
        ログインに戻る
      </RouteLink>
    </form>
  )
}
