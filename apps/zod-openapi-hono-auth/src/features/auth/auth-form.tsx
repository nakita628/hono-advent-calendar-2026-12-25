import { useState } from 'react'
import { css } from 'styled-system/css'

import { Button, LinkButton } from '@/components/button'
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
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
      {isSignup ? <EmailVerificationForm /> : <LoginForm />}
      <LinkButton href="/api/oauth/github">GitHub でログイン</LinkButton>
      <LinkButton href="/api/oauth/google">Google でログイン</LinkButton>
      {props.hasOauthError && (
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          外部アカウントでログインできませんでした。
        </p>
      )}
      <Button
        variant="link"
        onClick={() => {
          setIsSignup(!isSignup)
        }}
      >
        {isSignup ? 'アカウントをお持ちの方はこちら' : 'アカウントを作成'}
      </Button>
    </div>
  )
}
