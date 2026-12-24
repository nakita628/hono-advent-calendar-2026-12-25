import * as stylex from '@stylexjs/stylex'
import { createFileRoute } from '@tanstack/react-router'

import { Alert } from '@/components/alert'
import { PageLink } from '@/components/button'
import { Card } from '@/components/card'
import { PasswordResetForm } from '@/features/auth/password-reset-form'
import { space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  stack: {
    gap: space.lg,
    display: 'flex',
    flexDirection: 'column',
  },
})

export const Route = createFileRoute('/reset-password')({
  // トークンは、この画面を開いたときに読んでおく。描くたびに URL から読むと、次の画面に移り始めた
  // 時点でもう消えていて、移り終わるまで「リンクが正しくありません」と出てしまう。
  beforeLoad: ({ location }) => ({ token: new URLSearchParams(location.hash).get('token') }),
  component: RouteComponent,
})

/**
 * パスワード再設定のメールのリンク先（`/reset-password#token=...`）。
 *
 * トークンは、登録のメールと同じく URL のフラグメントで届く。新しいパスワードを設定する
 * リクエストまで、ブラウザの外に出ない。
 */
function RouteComponent() {
  const { token } = Route.useRouteContext()
  return (
    <Card>
      {token === null ? (
        <div {...stylex.props(styles.stack)}>
          <Alert>リンクが正しくありません。もう一度メールを受け取ってください。</Alert>
          <PageLink to="/forgot-password">パスワードを再設定</PageLink>
        </div>
      ) : (
        <PasswordResetForm token={token} />
      )}
    </Card>
  )
}
