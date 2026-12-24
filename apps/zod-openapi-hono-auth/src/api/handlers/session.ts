import type { RouteHandler } from '@hono/zod-openapi'
import { deleteCookie, setCookie } from 'hono/cookie'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
  SECOND_FACTOR_TOKEN_COOKIE,
  SECOND_FACTOR_TOKEN_MAX_AGE,
} from '@/api/constants'
import { TooManyRequestsError, UnauthorizedError } from '@/api/errors'
import type { Env } from '@/api/lib'
import type {
  deleteSessionRoute,
  postSessionRoute,
  postSessionSecondFactorRoute,
} from '@/api/routes'
import { SecondFactorChallengeSchema, UserSchema } from '@/api/routes'
import * as SecondFactorUseCase from '@/api/usecases'
import * as SessionUseCase from '@/api/usecases'

/**
 * POST /api/session: メールアドレスとパスワードでログインする。
 *
 * トークンはボディに入れない。アクセストークンとリフレッシュトークンは HttpOnly の Cookie に
 * 設定し、ボディはログインしたユーザーにする。
 *
 * 2 段階認証が有効なユーザーには 202 を返す。ログインの Cookie は付けず、2 段階目のトークン
 * （これも HttpOnly の Cookie）だけを付ける。`POST /api/session/second-factor` がログインを
 * 終える。
 *
 * - ログインできた: 201 ユーザー + Set-Cookie（`__Host-access_token`、`__Host-refresh_token`）
 * - 2 段階目が残っている: 202 `{ secondFactor }` + Set-Cookie（`__Host-second_factor_token`）
 * - UnauthorizedError（アドレスまたはパスワードが違う）: 401 problem
 * - TooManyRequestsError（同じアドレスへの試行が多すぎる）: 429 problem + `Retry-After`
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const postSessionRouteHandler: RouteHandler<typeof postSessionRoute, Env> = async (c) => {
  const data = c.req.valid('json')
  try {
    const session = await SessionUseCase.createSession({
      email: data.email,
      password: data.password,
      userAgent: c.var.userAgent,
    })
    if (session.type === 'second-factor') {
      setCookie(c, SECOND_FACTOR_TOKEN_COOKIE, session.secondFactorToken, {
        prefix: 'host',
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
        path: '/',
        maxAge: SECOND_FACTOR_TOKEN_MAX_AGE,
      })
      return c.json(
        SecondFactorChallengeSchema.parse({ secondFactor: session.secondFactor }),
        202,
        { 'Cache-Control': 'no-store' },
      )
    }
    setCookie(c, ACCESS_TOKEN_COOKIE, session.accessToken, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: ACCESS_TOKEN_MAX_AGE,
    })
    setCookie(c, REFRESH_TOKEN_COOKIE, session.refreshToken, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: REFRESH_TOKEN_MAX_AGE,
    })
    return c.json(UserSchema.parse(session.user), 201, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return c.json(
        {
          type: '/problems/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: error.message,
          instance: c.req.path,
        } as const,
        401,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    if (error instanceof TooManyRequestsError) {
      return c.json(
        {
          type: '/problems/too-many-requests',
          title: 'Too Many Requests',
          status: 429,
          detail: 'ログインの試行が多すぎます。1 分ほど待ってからやり直してください。',
          instance: c.req.path,
        } as const,
        429,
        {
          'Content-Type': 'application/problem+json',
          'Retry-After': String(error.retryAfter),
        },
      )
    }
    throw error
  }
}

/**
 * DELETE /api/session: ログアウトする。
 *
 * リフレッシュトークンのログインを終わらせ、両方の Cookie を削除する。公開の操作なので、
 * トークンの期限が切れていても動き、終わらせるログインが無くても成功する。
 *
 * - 完了: 204 + Set-Cookie（両方の Cookie を削除）
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem。Cookie は残るので、
 *   ログアウトをやり直せる
 */
export const deleteSessionRouteHandler: RouteHandler<typeof deleteSessionRoute, Env> = async (
  c,
) => {
  const data = c.req.valid('cookie')
  await SessionUseCase.deleteSession({ refreshToken: data['__Host-refresh_token'] })
  deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
  return c.body(null, 204)
}

/**
 * POST /api/session/second-factor: ログインの 2 段階目。
 *
 * 認証アプリのコードかリカバリーコードを、1 段階目が付けた 2 段階目のトークンの Cookie と
 * 一緒に受け取る。通ったら、ログインの Cookie を設定し、2 段階目のトークンの Cookie を削除する。
 *
 * - ログインできた: 201 ユーザー + Set-Cookie（`__Host-access_token`、`__Host-refresh_token`、
 *   `__Host-second_factor_token` を削除）
 * - UnauthorizedError（1 段階目が無い・期限切れ、またはコードが違う）: 401 problem
 * - TooManyRequestsError（間違いが多すぎてロック中）: 429 problem + `Retry-After`
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const postSessionSecondFactorRouteHandler: RouteHandler<
  typeof postSessionSecondFactorRoute,
  Env
> = async (c) => {
  const data = { ...c.req.valid('json'), ...c.req.valid('cookie') }
  try {
    const session = await SecondFactorUseCase.createSessionSecondFactor({
      secondFactorToken: data['__Host-second_factor_token'],
      code: data.code,
      userAgent: c.var.userAgent,
    })
    setCookie(c, ACCESS_TOKEN_COOKIE, session.accessToken, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: ACCESS_TOKEN_MAX_AGE,
    })
    setCookie(c, REFRESH_TOKEN_COOKIE, session.refreshToken, {
      prefix: 'host',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: REFRESH_TOKEN_MAX_AGE,
    })
    deleteCookie(c, SECOND_FACTOR_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
    return c.json(UserSchema.parse(session.user), 201, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return c.json(
        {
          type: '/problems/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: error.message,
          instance: c.req.path,
        } as const,
        401,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    if (error instanceof TooManyRequestsError) {
      return c.json(
        {
          type: '/problems/too-many-requests',
          title: 'Too Many Requests',
          status: 429,
          detail:
            'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。',
          instance: c.req.path,
        } as const,
        429,
        {
          'Content-Type': 'application/problem+json',
          'Retry-After': String(error.retryAfter),
        },
      )
    }
    throw error
  }
}
