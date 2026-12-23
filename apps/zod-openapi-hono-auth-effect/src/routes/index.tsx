import { createFileRoute } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'

import { Account } from '@/features/auth/account'
import { AuthForm } from '@/features/auth/auth-form'
import { useMe } from '@/hooks'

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
    return <p className="p-8 text-gray-600">読み込み中…</p>
  }
  if (me.isSuccess) {
    return (
      <main className="mx-auto max-w-sm p-8">
        <Account name={me.data.name} email={me.data.email} totpEnabled={me.data.totpEnabled} />
      </main>
    )
  }
  // 401 は未ログイン。それ以外の失敗（500・ネットワーク）をログインフォームでごまかさない。
  if (me.error instanceof DetailedError && me.error.statusCode === 401) {
    return (
      <main className="mx-auto max-w-sm p-8">
        <AuthForm hasOauthError={search.error === 'oauth'} />
      </main>
    )
  }
  return (
    <p role="alert" className="p-8 text-red-600">
      読み込めませんでした。しばらくしてから再読み込みしてください。
    </p>
  )
}
