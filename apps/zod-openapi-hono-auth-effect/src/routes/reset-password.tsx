import { createFileRoute, Link } from '@tanstack/react-router'

import { PasswordResetForm } from '@/features/auth/password-reset-form'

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
    <main className="mx-auto max-w-sm p-8">
      {token === null ? (
        <div className="flex flex-col gap-4">
          <p role="alert" className="text-red-600">
            リンクが正しくありません。もう一度メールを受け取ってください。
          </p>
          <Link to="/forgot-password" className="text-sm text-orange-600 underline">
            パスワードを再設定
          </Link>
        </div>
      ) : (
        <PasswordResetForm token={token} />
      )}
    </main>
  )
}
