import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'

import { Alert } from '@/components/alert'
import { Button, ButtonLink } from '@/components/button'
import { EmailVerificationForm } from '@/features/auth/email-verification-form'
import { LoginForm } from '@/features/auth/login-form'
import { colors, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  stack: {
    gap: space.lg,
    display: 'flex',
    flexDirection: 'column',
  },
  // フォームとプロバイダーのログインの間の線。
  divider: {
    margin: 0,
    borderColor: colors.border,
    borderStyle: 'solid',
    borderWidth: 0,
    borderBlockStartWidth: 1,
    width: '100%',
  },
})

/**
 * 未ログインの訪問者向けのフォーム。メールアドレスでログイン・登録するか、GitHub / Google で
 * ログインする。登録の最初に聞くのはメールアドレスだけで、続きはメールのリンク先のページで行う。
 *
 * 外部ログインはただのリンク。サーバーが `state` と PKCE の verifier を Cookie に保存してブラウザを
 * プロバイダーへ送り、戻ってきたときにログインさせる。ページは何もしない。
 */
export function AuthForm(props: { readonly hasOauthError: boolean }) {
  const [isSignup, setIsSignup] = useState(false)

  return (
    <div {...stylex.props(styles.stack)}>
      {isSignup ? <EmailVerificationForm /> : <LoginForm />}
      <hr {...stylex.props(styles.divider)} />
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
