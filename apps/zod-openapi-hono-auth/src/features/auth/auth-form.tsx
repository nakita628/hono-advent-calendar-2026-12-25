import { useState } from 'react'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Button, ButtonLink } from '@/components/button'
import { EmailVerificationForm } from '@/features/auth/email-verification-form'
import { LoginForm } from '@/features/auth/login-form'

type AuthFormProps = {
  /** 失敗した OAuth のコールバックから開かれたか（`/?error=oauth`） */
  readonly hasOauthError: boolean
}

/**
 * 未ログインの訪問者向けのフォーム。メールアドレスでログイン・登録するか、GitHub / Google で
 * ログインする。登録の最初に聞くのはメールアドレスだけで、続きはメールのリンク先のページで行う。
 *
 * 外部ログインはただのリンク。サーバーが `state` と PKCE の verifier を Cookie に保存して
 * ブラウザをプロバイダーへ送り、戻ってきたときにログインさせる。ページは何もしない。
 */
export function AuthForm(props: AuthFormProps) {
  const [isSignup, setIsSignup] = useState(false)

  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: 'lg' })}>
      {isSignup ? <EmailVerificationForm /> : <LoginForm />}
      <hr className={css({ w: '100%', borderColor: 'border' })} />
      <ButtonLink href="/api/oauth/github">GitHub でログイン</ButtonLink>
      <ButtonLink href="/api/oauth/google">Google でログイン</ButtonLink>
      {props.hasOauthError && <Alert>外部アカウントでログインできませんでした。</Alert>}
      <Button
        variant="link"
        size="small"
        onClick={() => {
          setIsSignup(!isSignup)
        }}
      >
        {isSignup ? 'アカウントをお持ちの方はこちら' : 'アカウントを作成'}
      </Button>
    </div>
  )
}
