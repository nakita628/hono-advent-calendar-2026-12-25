import type { RouteHandler } from '@hono/zod-openapi'
import { deleteCookie } from 'hono/cookie'

import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/api/constants'
import {
  ConflictError,
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
} from '@/api/errors'
import type { Env } from '@/api/lib'
import type {
  deleteMeDevicesIdRoute,
  deleteMeDevicesRoute,
  deleteMeRoute,
  deleteMeTotpRoute,
  getMeDevicesRoute,
  getMeRoute,
  postMeTotpRoute,
  putMeTotpRoute,
} from '@/api/routes'
import { DeviceListSchema, RecoveryCodesSchema, TotpSetupSchema, UserSchema } from '@/api/routes'
import * as DeviceUseCase from '@/api/usecases'
import * as SecondFactorUseCase from '@/api/usecases'
import * as UserUseCase from '@/api/usecases'

/**
 * GET /api/me: ログイン中のユーザーを返す。
 *
 * この handler が動く前に、auth ミドルウェアがアクセストークンを検証（または更新）している。
 * `c.var.userId` はそこで分かったユーザー。
 *
 * - 見つかった: 200 ユーザー
 * - UnauthorizedError（ユーザーが退会済み）: 401 problem + Set-Cookie（両方の Cookie を削除）
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const getMeRouteHandler: RouteHandler<typeof getMeRoute, Env> = async (c) => {
  try {
    const user = await UserUseCase.readMe({ userId: c.var.userId })
    return c.json(UserSchema.parse(user), 200, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
      deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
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
    throw error
  }
}

/**
 * DELETE /api/me: 退会する。
 *
 * そのユーザーのログインをすべて終わらせ、両方の Cookie を削除する。
 *
 * - 退会できた: 204 + Set-Cookie（両方の Cookie を削除）
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const deleteMeRouteHandler: RouteHandler<typeof deleteMeRoute, Env> = async (c) => {
  await UserUseCase.deleteMe({ userId: c.var.userId })
  deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
  return c.body(null, 204)
}

/**
 * GET /api/me/devices: ログイン中の端末の一覧を返す。
 *
 * - 読めた: 200 端末の配列（最後に使った順。この端末は `current` が true）
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const getMeDevicesRouteHandler: RouteHandler<typeof getMeDevicesRoute, Env> = async (c) => {
  const devices = await DeviceUseCase.readDevices({
    userId: c.var.userId,
    deviceId: c.var.deviceId,
  })
  return c.json(DeviceListSchema.parse(devices), 200, { 'Cache-Control': 'no-store' })
}

/**
 * DELETE /api/me/devices: この端末を除く、すべての端末をログアウトさせる。
 *
 * - ログアウトさせた（ほかに端末が無いときも）: 204
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const deleteMeDevicesRouteHandler: RouteHandler<typeof deleteMeDevicesRoute, Env> = async (
  c,
) => {
  await DeviceUseCase.deleteOtherDevices({ userId: c.var.userId, deviceId: c.var.deviceId })
  return c.body(null, 204)
}

/**
 * DELETE /api/me/devices/{id}: 選んだ端末をログアウトさせる。
 *
 * - ログアウトさせた: 204。ほかの人の端末や、もう無い端末の ID でも同じ応答で、何も起きない
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const deleteMeDevicesIdRouteHandler: RouteHandler<
  typeof deleteMeDevicesIdRoute,
  Env
> = async (c) => {
  const data = c.req.valid('param')
  await DeviceUseCase.deleteDevice({ userId: c.var.userId, deviceId: data.id })
  return c.body(null, 204)
}

/**
 * POST /api/me/totp: 2 段階認証の設定を始める。
 *
 * 認証アプリに入れる秘密を返す。手で入力する base32 と、画面が QR コードにする鍵 URI。
 * `PUT /api/me/totp` がコードで設定を確かめるまで、ログインは何も変わらない。
 *
 * - 始められた: 201 `{ secret, uri }`
 * - UnauthorizedError（ユーザーが退会済み）: 401 problem + Set-Cookie（両方の Cookie を削除）
 * - ConflictError（2 段階認証がすでに有効）: 409 problem
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const postMeTotpRouteHandler: RouteHandler<typeof postMeTotpRoute, Env> = async (c) => {
  try {
    const setup = await SecondFactorUseCase.createTotp({ userId: c.var.userId })
    return c.json(TotpSetupSchema.parse(setup), 201, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
      deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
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
    if (error instanceof ConflictError) {
      return c.json(
        {
          type: '/problems/conflict',
          title: 'Conflict',
          status: 409,
          detail: error.message,
          instance: c.req.path,
        } as const,
        409,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    throw error
  }
}

/**
 * PUT /api/me/totp: 認証アプリのコードで設定を確かめ、2 段階認証を有効にする。
 *
 * 応答はリカバリーコード。見せるのはこの 1 回だけで、サーバーはハッシュしか持たない。
 *
 * - 有効にできた: 200 `{ recoveryCodes }`
 * - ForbiddenError（コードが違う）: 403 problem
 * - ConflictError（進行中の設定が無い、またはすでに有効）: 409 problem
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const putMeTotpRouteHandler: RouteHandler<typeof putMeTotpRoute, Env> = async (c) => {
  const data = c.req.valid('json')
  try {
    const issued = await SecondFactorUseCase.updateTotp({ userId: c.var.userId, code: data.code })
    return c.json(RecoveryCodesSchema.parse(issued), 200, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return c.json(
        {
          type: '/problems/forbidden',
          title: 'Forbidden',
          status: 403,
          detail: error.message,
          instance: c.req.path,
        } as const,
        403,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    if (error instanceof ConflictError) {
      return c.json(
        {
          type: '/problems/conflict',
          title: 'Conflict',
          status: 409,
          detail: error.message,
          instance: c.req.path,
        } as const,
        409,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    throw error
  }
}

/**
 * DELETE /api/me/totp: 2 段階認証を無効にする。
 *
 * ログインしているだけでは足りない。認証アプリのコードかリカバリーコードを、
 * `Second-Factor-Code` ヘッダーで受け取る（DELETE のリクエストには本文が無い）。
 *
 * - 無効にできた: 204
 * - ForbiddenError（コードが違う）: 403 problem
 * - ConflictError（2 段階認証が有効ではない）: 409 problem
 * - TooManyRequestsError（間違いが多すぎてロック中）: 429 problem + `Retry-After`
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const deleteMeTotpRouteHandler: RouteHandler<typeof deleteMeTotpRoute, Env> = async (c) => {
  const data = c.req.valid('header')
  try {
    await SecondFactorUseCase.deleteTotp({ userId: c.var.userId, code: data['Second-Factor-Code'] })
    return c.body(null, 204)
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return c.json(
        {
          type: '/problems/forbidden',
          title: 'Forbidden',
          status: 403,
          detail: error.message,
          instance: c.req.path,
        } as const,
        403,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    if (error instanceof ConflictError) {
      return c.json(
        {
          type: '/problems/conflict',
          title: 'Conflict',
          status: 409,
          detail: error.message,
          instance: c.req.path,
        } as const,
        409,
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
