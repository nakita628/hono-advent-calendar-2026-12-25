import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'

import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/api/constants'
import { InvalidTokenError } from '@/api/errors'
import type { Env } from '@/api/lib'
import { deleteSessionCookies, setSessionCookies } from '@/api/lib'
import * as JwtService from '@/api/services'
import * as SessionUseCase from '@/api/usecases'

// main.tsp で `@useAuth(NoAuth)` を付けて認証を外した操作。/api 配下のそれ以外のリクエストは
// ログイン中のユーザーからのものでなければならない。あとから足した操作は、ここに書くまで
// 保護される。
const PUBLIC_OPERATIONS: ReadonlySet<string> = new Set([
  'POST /api/email-verifications',
  'POST /api/users',
  'POST /api/password-resets',
  'PUT /api/password',
  'POST /api/session',
  'DELETE /api/session',
  'POST /api/session/second-factor',
  'GET /api/oauth/github',
  'GET /api/oauth/github/callback',
  'GET /api/oauth/google',
  'GET /api/oauth/google/callback',
  'GET /api/.well-known/jwks.json',
])

type ReadAccessTokenUserIdInput = {
  /** アクセストークンの Cookie の値 */
  readonly token: string
}

/**
 * アクセストークンからユーザー ID を読む。トークンが検証を通らなければ undefined を返し、
 * 次にリフレッシュトークンを試す。
 */
async function readAccessTokenUserId(input: ReadAccessTokenUserIdInput) {
  try {
    const verified = await JwtService.verifyAccessToken({ token: input.token })
    return verified.userId
  } catch (error) {
    if (error instanceof InvalidTokenError) {
      // 期限切れは普通に起こる。それ以外の理由で通らないトークンは、調べる価値がある。
      if (error.reason === 'invalid') {
        // oxlint-disable-next-line no-console
        console.warn('不正なアクセストークン')
      }
      return undefined
    }
    throw error
  }
}

/**
 * API の認証の関門。ログイン中のユーザーからのリクエストだけを通し、handler のために
 * `c.var.userId` を設定する。ブラウザはトークンを持たない。どちらのトークンも HttpOnly の
 * Cookie で、更新はここで行う。
 *
 * - アクセストークン（5 分）は署名だけで検証する。データベースには触れない。
 * - 無い、または検証を通らないときは、リフレッシュトークンでログインを続ける
 *   （`refreshSession`）。両方の Cookie を設定し直して、リクエストをそのまま進める。
 *   画面はアクセストークンが切れていたことに気づかない。
 * - 認証できないリクエストには 401 の problem（RFC 9457）を返し、両方の Cookie を削除する。
 *   「Cookie が無い」と「トークンが通らない」は、外からは同じに見える。
 * - それ以外のエラー（更新中の DatabaseError）は `app.onError` まで投げる。応答は 500 で
 *   Cookie は残るので、障害でログアウトされることはない。
 * - 認証済みのリクエストへの応答はキャッシュさせない（`Cache-Control: no-store`）。
 */
export const auth = createMiddleware<Env>(async (c, next) => {
  if (PUBLIC_OPERATIONS.has(`${c.req.method} ${c.req.path}`)) {
    return next()
  }
  c.header('Cache-Control', 'no-store')
  const accessToken = getCookie(c, ACCESS_TOKEN_COOKIE, 'host')
  if (accessToken !== undefined) {
    const userId = await readAccessTokenUserId({ token: accessToken })
    if (userId !== undefined) {
      c.set('userId', userId)
      return next()
    }
  }
  const refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE, 'host')
  if (refreshToken === undefined) {
    deleteSessionCookies(c)
    return c.json(
      {
        type: '/problems/unauthorized',
        title: 'Unauthorized',
        status: 401,
        detail: 'ログインしていません。',
        instance: c.req.path,
      } as const,
      401,
      { 'Content-Type': 'application/problem+json' },
    )
  }
  try {
    const refreshed = await SessionUseCase.refreshSession({ refreshToken })
    setSessionCookies(c, refreshed)
    c.set('userId', refreshed.userId)
  } catch (error) {
    if (error instanceof InvalidTokenError) {
      deleteSessionCookies(c)
      return c.json(
        {
          type: '/problems/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: 'ログインしていません。',
          instance: c.req.path,
        } as const,
        401,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    throw error
  }
  return next()
})
