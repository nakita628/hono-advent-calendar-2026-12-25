import * as stylex from '@stylexjs/stylex'
import { createFileRoute } from '@tanstack/react-router'

import { Alert } from '@/components/alert'
import { PageLink } from '@/components/button'
import { Card } from '@/components/card'
import { SignupForm } from '@/features/auth/signup-form'
import { space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  stack: {
    gap: space.lg,
    display: 'flex',
    flexDirection: 'column',
  },
})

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
 * サーバーのログにも `Referer` ヘッダーにも残らない。登録を終えるリクエストの本文で、1 回だけ送る。
 */
function RouteComponent() {
  const { token } = Route.useRouteContext()
  return (
    <Card>
      {token === null ? (
        <div {...stylex.props(styles.stack)}>
          <Alert>リンクが正しくありません。もう一度登録を始めてください。</Alert>
          <PageLink to="/">トップページへ</PageLink>
        </div>
      ) : (
        <SignupForm token={token} />
      )}
    </Card>
  )
}
