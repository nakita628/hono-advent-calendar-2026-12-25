import * as stylex from '@stylexjs/stylex'
import { createFileRoute } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'

import { Alert } from '@/components/alert'
import { Card } from '@/components/card'
import { Account } from '@/features/auth/account'
import { AuthForm } from '@/features/auth/auth-form'
import { useMe } from '@/hooks'
import { colors } from '@/styles/tokens.stylex'

const styles = stylex.create({
  loading: {
    color: colors.textMuted,
  },
})

export const Route = createFileRoute('/')({
  // ログインに失敗した OAuth のコールバックは `/?error=oauth` に戻ってくる。
  validateSearch: (search) => (search['error'] === 'oauth' ? ({ error: 'oauth' } as const) : {}),
  component: RouteComponent,
})

/**
 * トップページ。ログイン中はアカウント、未ログインならフォームを表示する。
 *
 * ページはトークンを持たない。ログイン中かどうかは `GET /api/me` の応答で決まる。ブラウザが
 * HttpOnly の Cookie を自動で送り、トークンの更新はサーバーが行う。
 */
function RouteComponent() {
  const search = Route.useSearch()
  const me = useMe()
  if (me.isPending) {
    return <p {...stylex.props(styles.loading)}>読み込み中…</p>
  }
  if (me.isSuccess) {
    return (
      <Card>
        <Account name={me.data.name} email={me.data.email} totpEnabled={me.data.totpEnabled} />
      </Card>
    )
  }
  // 401 は未ログイン。それ以外の失敗（500・ネットワーク）をログインフォームでごまかさない。
  if (me.error instanceof DetailedError && me.error.statusCode === 401) {
    return (
      <Card>
        <AuthForm hasOauthError={search.error === 'oauth'} />
      </Card>
    )
  }
  return <Alert>読み込めませんでした。しばらくしてから再読み込みしてください。</Alert>
}
