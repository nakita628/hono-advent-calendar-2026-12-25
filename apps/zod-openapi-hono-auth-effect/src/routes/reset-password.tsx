import { createFileRoute, Link, useLocation } from '@tanstack/react-router'

import { PasswordResetForm } from '@/features/auth/password-reset-form'

export const Route = createFileRoute('/reset-password')({ component: RouteComponent })

/**
 * パスワード再設定のメールのリンク先（`/reset-password#token=...`）。
 *
 * トークンは、登録のメールと同じく URL のフラグメントで届く。新しいパスワードを設定する
 * リクエストまで、ブラウザの外に出ない。
 */
function RouteComponent() {
  const token = useLocation({
    select: (location) => new URLSearchParams(location.hash).get('token'),
  })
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
