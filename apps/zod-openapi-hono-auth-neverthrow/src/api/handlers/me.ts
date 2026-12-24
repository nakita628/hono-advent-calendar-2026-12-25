import type { RouteHandler } from '@hono/zod-openapi'
import { deleteCookie } from 'hono/cookie'

import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/api/constants'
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
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as getMeRouteHandler
 *   participant U as UserUseCase
 *   C->>M: GET /api/me（Cookie: __Host-access_token）
 *   M->>H: userId
 *   H->>U: readMe
 *   alt 見つかった
 *     U-->>H: user
 *     H-->>C: 200 user
 *   else ユーザーが退会済み
 *     U-->>H: UserNotFound
 *     H-->>C: 401 problem + Set-Cookie（Cookie を 2 つとも削除）
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const getMeRouteHandler: RouteHandler<typeof getMeRoute, Env> = (c) =>
  UserUseCase.readMe({ userId: c.var.userId }).match(
    (user) => c.json(UserSchema.parse(user), 200, { 'Cache-Control': 'no-store' }),
    (error) => {
      switch (error.type) {
        case 'UserNotFound':
          // トークンは正しいが、ユーザーは退会済み。ログインは終わっている。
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
        case 'DatabaseError':
          console.error('データベースエラー', error.cause)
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
    },
  )

/**
 * DELETE /api/me: 退会する。
 *
 * そのユーザーのログインをすべて終わらせ、両方の Cookie を削除する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as deleteMeRouteHandler
 *   participant U as UserUseCase
 *   C->>M: DELETE /api/me（Cookie: __Host-access_token）
 *   M->>H: userId
 *   H->>U: deleteMe
 *   alt 退会した
 *     U-->>H: 完了
 *     H-->>C: 204 + Set-Cookie（Cookie を 2 つとも削除）
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const deleteMeRouteHandler: RouteHandler<typeof deleteMeRoute, Env> = (c) =>
  UserUseCase.deleteMe({ userId: c.var.userId }).match(
    () => {
      deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
      deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
      return c.body(null, 204)
    },
    (error) => {
      console.error('データベースエラー', error.cause)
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
    },
  )

/**
 * GET /api/me/devices: ログイン中の端末の一覧を返す。
 *
 * 最後に使った順に並ぶ。この端末は `current` が true になる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as getMeDevicesRouteHandler
 *   participant U as DeviceUseCase
 *   C->>M: GET /api/me/devices（Cookie: __Host-access_token）
 *   M->>H: userId, deviceId
 *   H->>U: readDevices
 *   alt 読めた
 *     U-->>H: 端末の配列
 *     H-->>C: 200 端末の配列
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const getMeDevicesRouteHandler: RouteHandler<typeof getMeDevicesRoute, Env> = (c) =>
  DeviceUseCase.readDevices({ userId: c.var.userId, deviceId: c.var.deviceId }).match(
    (devices) => c.json(DeviceListSchema.parse(devices), 200, { 'Cache-Control': 'no-store' }),
    (error) => {
      console.error('データベースエラー', error.cause)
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
    },
  )

/**
 * DELETE /api/me/devices: この端末を除く、すべての端末をログアウトさせる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as deleteMeDevicesRouteHandler
 *   participant U as DeviceUseCase
 *   C->>M: DELETE /api/me/devices（Cookie: __Host-access_token）
 *   M->>H: userId, deviceId
 *   H->>U: deleteOtherDevices
 *   alt ログアウトさせた（ほかに端末が無いときも）
 *     U-->>H: 完了
 *     H-->>C: 204
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const deleteMeDevicesRouteHandler: RouteHandler<typeof deleteMeDevicesRoute, Env> = (c) =>
  DeviceUseCase.deleteOtherDevices({ userId: c.var.userId, deviceId: c.var.deviceId }).match(
    () => c.body(null, 204),
    (error) => {
      console.error('データベースエラー', error.cause)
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
    },
  )

/**
 * DELETE /api/me/devices/{id}: 選んだ端末をログアウトさせる。
 *
 * ほかの人の端末や、もう無い端末の ID でも同じ応答で、何も起きない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as deleteMeDevicesIdRouteHandler
 *   participant U as DeviceUseCase
 *   C->>M: DELETE /api/me/devices/{id}（Cookie: __Host-access_token）
 *   M->>H: userId
 *   H->>U: deleteDevice
 *   alt ログアウトさせた
 *     U-->>H: 完了
 *     H-->>C: 204
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const deleteMeDevicesIdRouteHandler: RouteHandler<typeof deleteMeDevicesIdRoute, Env> = (
  c,
) => {
  const data = c.req.valid('param')
  return DeviceUseCase.deleteDevice({ userId: c.var.userId, deviceId: data.id }).match(
    () => c.body(null, 204),
    (error) => {
      console.error('データベースエラー', error.cause)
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
    },
  )
}

/**
 * POST /api/me/totp: 2 段階認証の設定を始める。
 *
 * 応答は、認証アプリに入れる秘密。画面が QR コードにする鍵 URI と、手で入力する base32 の 2 通り。
 * 見せるのは 1 回だけで、キャッシュさせない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as postMeTotpRouteHandler
 *   participant U as SecondFactorUseCase
 *   C->>M: POST /api/me/totp（Cookie: __Host-access_token）
 *   M->>H: userId
 *   H->>U: createTotp
 *   alt 発行した
 *     U-->>H: secret, uri
 *     H-->>C: 201 { secret, uri }
 *   else ユーザーが退会済み
 *     U-->>H: UserNotFound
 *     H-->>C: 401 problem + Set-Cookie（Cookie を 2 つとも削除）
 *   else 2 段階認証がすでに有効
 *     U-->>H: TwoStepVerificationAlreadyOn
 *     H-->>C: 409 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const postMeTotpRouteHandler: RouteHandler<typeof postMeTotpRoute, Env> = (c) =>
  SecondFactorUseCase.createTotp({ userId: c.var.userId }).match(
    (setup) => c.json(TotpSetupSchema.parse(setup), 201, { 'Cache-Control': 'no-store' }),
    (error) => {
      switch (error.type) {
        case 'UserNotFound':
          // トークンは正しいが、ユーザーは退会済み。ログインは終わっている。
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
        case 'TwoStepVerificationAlreadyOn':
          return c.json(
            {
              type: '/problems/conflict',
              title: 'Conflict',
              status: 409,
              detail: '2 段階認証はすでに有効です。',
              instance: c.req.path,
            } as const,
            409,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'DatabaseError':
          console.error('データベースエラー', error.cause)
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
    },
  )

/**
 * PUT /api/me/totp: 認証アプリのコードで設定を確かめ、2 段階認証を有効にする。
 *
 * 応答はリカバリーコード。見せるのはこの 1 回だけで、サーバーはハッシュしか持たない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as putMeTotpRouteHandler
 *   participant U as SecondFactorUseCase
 *   C->>M: PUT /api/me/totp { code }（Cookie: __Host-access_token）
 *   M->>H: userId
 *   H->>U: updateTotp
 *   alt 有効にした
 *     U-->>H: recoveryCodes
 *     H-->>C: 200 { recoveryCodes }
 *   else コードが違う
 *     U-->>H: InvalidSecondFactorCode
 *     H-->>C: 403 problem
 *   else 進行中の設定が無い
 *     U-->>H: TotpSetupNotFound
 *     H-->>C: 409 problem
 *   else すでに有効
 *     U-->>H: TwoStepVerificationAlreadyOn
 *     H-->>C: 409 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const putMeTotpRouteHandler: RouteHandler<typeof putMeTotpRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return SecondFactorUseCase.updateTotp({ userId: c.var.userId, code: data.code }).match(
    (issued) => c.json(RecoveryCodesSchema.parse(issued), 200, { 'Cache-Control': 'no-store' }),
    (error) => {
      switch (error.type) {
        case 'InvalidSecondFactorCode':
          return c.json(
            {
              type: '/problems/forbidden',
              title: 'Forbidden',
              status: 403,
              detail: 'コードが違います。',
              instance: c.req.path,
            } as const,
            403,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'TotpSetupNotFound':
          return c.json(
            {
              type: '/problems/conflict',
              title: 'Conflict',
              status: 409,
              detail: '進行中の設定がありません。もう一度始めてください。',
              instance: c.req.path,
            } as const,
            409,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'TwoStepVerificationAlreadyOn':
          return c.json(
            {
              type: '/problems/conflict',
              title: 'Conflict',
              status: 409,
              detail: '2 段階認証はすでに有効です。',
              instance: c.req.path,
            } as const,
            409,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'DatabaseError':
          console.error('データベースエラー', error.cause)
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
    },
  )
}

/**
 * DELETE /api/me/totp: 2 段階認証を無効にする。
 *
 * ログインしているだけでは足りない。認証アプリのコードかリカバリーコードを、
 * `Second-Factor-Code` ヘッダーで受け取る（DELETE のリクエストには本文が無い）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant M as auth ミドルウェア
 *   participant H as deleteMeTotpRouteHandler
 *   participant U as SecondFactorUseCase
 *   C->>M: DELETE /api/me/totp（Second-Factor-Code, Cookie: __Host-access_token）
 *   M->>H: userId
 *   H->>U: deleteTotp
 *   alt 無効にした
 *     U-->>H: 完了
 *     H-->>C: 204
 *   else コードが違う
 *     U-->>H: InvalidSecondFactorCode
 *     H-->>C: 403 problem
 *   else 2 段階認証が有効ではない
 *     U-->>H: TwoStepVerificationOff
 *     H-->>C: 409 problem
 *   else 間違ったコードが多すぎる
 *     U-->>H: SecondFactorLocked
 *     H-->>C: 429 problem + Retry-After
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const deleteMeTotpRouteHandler: RouteHandler<typeof deleteMeTotpRoute, Env> = (c) => {
  const data = c.req.valid('header')
  return SecondFactorUseCase.deleteTotp({
    userId: c.var.userId,
    code: data['Second-Factor-Code'],
  }).match(
    () => c.body(null, 204),
    (error) => {
      switch (error.type) {
        case 'InvalidSecondFactorCode':
          return c.json(
            {
              type: '/problems/forbidden',
              title: 'Forbidden',
              status: 403,
              detail: 'コードが違います。',
              instance: c.req.path,
            } as const,
            403,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'TwoStepVerificationOff':
          return c.json(
            {
              type: '/problems/conflict',
              title: 'Conflict',
              status: 409,
              detail: '2 段階認証は有効ではありません。',
              instance: c.req.path,
            } as const,
            409,
            { 'Content-Type': 'application/problem+json' },
          )
        case 'SecondFactorLocked':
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
        case 'DatabaseError':
          console.error('データベースエラー', error.cause)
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
    },
  )
}
