import { createFileRoute } from '@tanstack/react-router'
import { css } from 'styled-system/css'

import { RouteLink } from '@/components/button'
import { SignupForm } from '@/features/auth/signup-form'

export const Route = createFileRoute('/signup')({
  // トークンは、この画面を開いたときに読んでおく。描くたびに URL から読むと、次の画面に移り始めた
  // 時点でもう消えていて、移り終わるまで「リンクが正しくありません」と出てしまう。
  beforeLoad: ({ location }) => ({ token: new URLSearchParams(location.hash).get('token') }),
  component: RouteComponent,
})

/**
 * 登録のメールのリンク先（`/signup#token=...`）。
 *
 * トークンは URL のフラグメントで届く。ブラウザはフラグメントを送らないので、ここに来るまでに
 * サーバーのログにも `Referer` ヘッダーにも残らない。登録を終えるリクエストの本文で、1 回だけ
 * 送る。
 */
function RouteComponent() {
  const { token } = Route.useRouteContext()
  return (
    <main className={css({ mx: 'auto', maxW: 'sm', p: '8' })}>
      {token === null ? (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
          <p role="alert" className={css({ color: 'red.600' })}>
            リンクが正しくありません。もう一度登録を始めてください。
          </p>
          <RouteLink to="/" variant="link">
            トップページへ
          </RouteLink>
        </div>
      ) : (
        <SignupForm token={token} />
      )}
    </main>
  )
}
