import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
} from '@/api/constants'
import type { Env } from '@/api/lib'
import * as JwtService from '@/api/services'
import * as SessionUseCase from '@/api/usecases'

// main.tsp で `@useAuth(NoAuth)` を付けて認証を外した操作。/api 配下のそれ以外のリクエストは、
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

/**
 * リクエストを送ったブラウザの User-Agent を、`c.var.userAgent` に入れる。ログインを始める handler が、
 * 持ち主が端末を見分けられるように、ログインと一緒に残す。
 *
 * 長すぎるもの（512 文字を超えるもの）は切り詰める。目安に残すだけの値なので、無くても長くても、
 * ログインは断らない。
 */
export const clientInfo = createMiddleware<Env>(async (c, next) => {
  c.set('userAgent', c.req.header('User-Agent')?.slice(0, 512))
  return next()
})

/**
 * API の認証の門。ログイン中のユーザーのリクエストだけを通し、handler のために `c.var.userId`
 * （`UserId`）と `c.var.deviceId`（`DeviceId`）を設定する。ブラウザはトークンを持たない。2 つの
 * トークンはどちらも HttpOnly の Cookie で、更新はここで行う。
 *
 * - アクセストークン（5 分）は署名だけで検証する。データベースには触れない。
 * - 無い、または検証を通らないときは、リフレッシュトークンでログインを続ける（`refreshSession`）。
 *   両方の Cookie を設定し直して、リクエストをそのまま進める。画面はアクセストークンが切れていた
 *   ことに気づかない。
 * - 認証できないリクエストには 401 の problem を返し、両方の Cookie を削除する。「Cookie が無い」と
 *   「トークンが通らない」は、外からは同じに見える。
 * - 更新中にデータベースが失敗したときは 500 を返し、Cookie は残す。障害でログアウトされることは
 *   ない。
 * - 認証済みのリクエストへの応答はキャッシュさせない（`Cache-Control: no-store`）。
 *
 * usecase は失敗を値で返し、ログには書かない。何をログに残すか（検証を通らないトークン、2 度
 * 使われたリフレッシュトークン、データベースの失敗）は、境目であるここで決める。
 *
 * ```mermaid
 * flowchart TD
 *   A[リクエスト] --> B{公開の操作か}
 *   B -- はい --> N[次へ]
 *   B -- いいえ --> C[Cache-Control: no-store]
 *   C --> D{JwtService.verifyAccessToken が Ok か}
 *   D -- はい --> G["c.set userId, deviceId"] --> N
 *   D -- いいえ --> R{リフレッシュトークンの Cookie があるか}
 *   R -- いいえ --> E[401 problem。Cookie を削除]
 *   R -- はい --> F{SessionUseCase.refreshSession}
 *   F -- InvalidToken / RefreshTokenReused --> E
 *   F -- DatabaseError --> S[500 problem]
 *   F -- Ok --> K[Cookie を 2 つとも設定] --> G
 * ```
 */
export const auth = createMiddleware<Env>(async (c, next) => {
  if (PUBLIC_OPERATIONS.has(`${c.req.method} ${c.req.path}`)) {
    return next()
  }
  c.header('Cache-Control', 'no-store')
  const accessToken = getCookie(c, ACCESS_TOKEN_COOKIE, 'host')
  if (accessToken !== undefined) {
    const verified = await JwtService.verifyAccessToken({ token: accessToken })
    if (verified.isOk()) {
      c.set('userId', verified.value.userId)
      c.set('deviceId', verified.value.deviceId)
      return next()
    }
    // 期限切れは普通に起こる。それ以外の理由で通らないトークンは、調べる価値がある。
    if (verified.error.reason === 'invalid') {
      console.warn('不正なアクセストークン')
    }
  }
  const refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE, 'host')
  if (refreshToken === undefined) {
    deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
    deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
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
  const refreshed = await SessionUseCase.refreshSession({ refreshToken })
  if (refreshed.isErr()) {
    if (refreshed.error.type === 'DatabaseError') {
      console.error('データベースエラー', refreshed.error.cause)
      return c.json(
        {
          type: '/problems/internal-server-error',
          title: 'Internal Server Error',
          status: 500,
          detail: '予期しないエラーが発生しました。',
          instance: c.req.path,
        } as const,
        500,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    // ログインはもう終わらせてある。盗んだ者もユーザーも、ログインし直すことになる。
    if (refreshed.error.type === 'RefreshTokenReused') {
      console.warn('リフレッシュトークンの再利用を検知', {
        userId: refreshed.error.userId,
        familyId: refreshed.error.familyId,
      })
    }
    deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
    deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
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
  setCookie(c, ACCESS_TOKEN_COOKIE, refreshed.value.accessToken, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: ACCESS_TOKEN_MAX_AGE,
  })
  setCookie(c, REFRESH_TOKEN_COOKIE, refreshed.value.refreshToken, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: REFRESH_TOKEN_MAX_AGE,
  })
  c.set('userId', refreshed.value.userId)
  c.set('deviceId', refreshed.value.deviceId)
  return next()
})
