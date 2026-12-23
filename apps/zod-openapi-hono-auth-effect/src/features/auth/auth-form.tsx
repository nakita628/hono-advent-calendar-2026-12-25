import { useState } from 'react'

import { EmailVerificationForm } from '@/features/auth/email-verification-form'
import { LoginForm } from '@/features/auth/login-form'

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
    <div className="flex flex-col gap-4">
      {isSignup ? <EmailVerificationForm /> : <LoginForm />}
      <a href="/api/oauth/github" className="rounded border border-gray-300 px-4 py-2 text-center">
        GitHub でログイン
      </a>
      <a href="/api/oauth/google" className="rounded border border-gray-300 px-4 py-2 text-center">
        Google でログイン
      </a>
      {props.hasOauthError && (
        <p role="alert" className="text-sm text-red-600">
          外部アカウントでログインできませんでした。
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          setIsSignup(!isSignup)
        }}
        className="text-sm text-orange-600 underline"
      >
        {isSignup ? 'アカウントをお持ちの方はこちら' : 'アカウントを作成'}
      </button>
    </div>
  )
}
