import { createFileRoute } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { css } from 'styled-system/css'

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

const page = css({ mx: 'auto', maxW: 'sm', p: '8' })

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
    return <p className={css({ p: '8', color: 'gray.600' })}>読み込み中…</p>
  }
  if (me.isSuccess) {
    return (
      <main className={page}>
        <Account name={me.data.name} email={me.data.email} totpEnabled={me.data.totpEnabled} />
      </main>
    )
  }
  // 401 は未ログイン。それ以外の失敗（500・ネットワーク）をログインフォームでごまかさない。
  if (me.error instanceof DetailedError && me.error.statusCode === 401) {
    return (
      <main className={page}>
        <AuthForm hasOauthError={search.error === 'oauth'} />
      </main>
    )
  }
  return (
    <p role="alert" className={css({ p: '8', color: 'red.600' })}>
      読み込めませんでした。しばらくしてから再読み込みしてください。
    </p>
  )
}
