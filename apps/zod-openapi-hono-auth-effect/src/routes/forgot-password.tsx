import { createFileRoute } from '@tanstack/react-router'

import { PasswordResetRequestForm } from '@/features/auth/password-reset-request-form'

export const Route = createFileRoute('/forgot-password')({ component: RouteComponent })

/** パスワード再設定のメールを頼むページ。 */
function RouteComponent() {
  return (
    <main className="mx-auto max-w-sm p-8">
      <PasswordResetRequestForm />
    </main>
  )
}
