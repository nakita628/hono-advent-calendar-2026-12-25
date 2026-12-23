import { createFileRoute } from '@tanstack/react-router'

import { SecondFactorForm } from '@/features/auth/second-factor-form'

export const Route = createFileRoute('/second-factor')({ component: RouteComponent })

/**
 * ログインの 2 段階目のページ。2 段階認証が有効なユーザーが、パスワードの後はログインフォームから、
 * GitHub / Google の後は OAuth のコールバックのリダイレクトで、ここに来る。
 */
function RouteComponent() {
  return (
    <main className="mx-auto max-w-sm p-8">
      <SecondFactorForm />
    </main>
  )
}
