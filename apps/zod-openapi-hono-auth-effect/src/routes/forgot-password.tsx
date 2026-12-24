import { createFileRoute } from '@tanstack/react-router'

import { Card } from '@/components/card'
import { PasswordResetRequestForm } from '@/features/auth/password-reset-request-form'

export const Route = createFileRoute('/forgot-password')({ component: RouteComponent })

/** パスワード再設定のメールを頼むページ。 */
function RouteComponent() {
  return (
    <Card>
      <PasswordResetRequestForm />
    </Card>
  )
}
