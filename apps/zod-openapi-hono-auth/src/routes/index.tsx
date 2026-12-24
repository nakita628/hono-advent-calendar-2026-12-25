import { createFileRoute } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { css } from 'styled-system/css'

import { Alert } from '@/components/alert'
import { Card } from '@/components/card'
import { Account } from '@/features/auth/account'
import { AuthForm } from '@/features/auth/auth-form'
import { useMe } from '@/hooks'

type RouteSearch = {
  /** ログインに失敗した OAuth のコールバックが付ける（`/?error=oauth`） */
  readonly error?: 'oauth'
}

export const Route = createFileRoute('/')({
  validateSearch: (search): RouteSearch => (search['error'] === 'oauth' ? { error: 'oauth' } : {}),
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
    return <p className={css({ color: 'textMuted' })}>読み込み中…</p>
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
