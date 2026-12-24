import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'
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
 *     U-->>H: UnauthorizedError
 *     H-->>C: 401 problem + Set-Cookie（Cookie を 2 つとも削除）
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const getMeRouteHandler: RouteHandler<typeof getMeRoute, Env> = (c) =>
  Effect.runPromise(
    Effect.matchEffect(UserUseCase.readMe({ userId: c.var.userId }), {
      onSuccess: (user) =>
        Effect.succeed(c.json(UserSchema.parse(user), 200, { 'Cache-Control': 'no-store' })),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('UnauthorizedError', (unauthorized) => {
            deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
            deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
            return Effect.succeed(
              c.json(
                {
                  type: '/problems/unauthorized',
                  title: 'Unauthorized',
                  status: 401,
                  detail: unauthorized.message,
                  instance: c.req.path,
                } as const,
                401,
                { 'Content-Type': 'application/problem+json' },
              ),
            )
          }),
          Match.tag('DatabaseError', (failure) =>
            Effect.logError('データベースエラー', failure.cause).pipe(
              Effect.as(
                c.json(
                  {
                    type: '/problems/internal-server-error',
                    title: 'Internal Server Error',
                    status: 500,
                    detail: '予期しないエラーが発生しました。',
                    instance: c.req.path,
                  } as const,
                  500,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
          ),
          Match.exhaustive,
        ),
    }),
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
  Effect.runPromise(
    Effect.matchEffect(UserUseCase.deleteMe({ userId: c.var.userId }), {
      onSuccess: () => {
        deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
        deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
        return Effect.succeed(c.body(null, 204))
      },
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('DatabaseError', (failure) =>
            Effect.logError('データベースエラー', failure.cause).pipe(
              Effect.as(
                c.json(
                  {
                    type: '/problems/internal-server-error',
                    title: 'Internal Server Error',
                    status: 500,
                    detail: '予期しないエラーが発生しました。',
                    instance: c.req.path,
                  } as const,
                  500,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
          ),
          Match.exhaustive,
        ),
    }),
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
  Effect.runPromise(
    Effect.matchEffect(
      DeviceUseCase.readDevices({ userId: c.var.userId, deviceId: c.var.deviceId }),
      {
        onSuccess: (devices) =>
          Effect.succeed(
            c.json(DeviceListSchema.parse(devices), 200, { 'Cache-Control': 'no-store' }),
          ),
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('DatabaseError', (failure) =>
              Effect.logError('データベースエラー', failure.cause).pipe(
                Effect.as(
                  c.json(
                    {
                      type: '/problems/internal-server-error',
                      title: 'Internal Server Error',
                      status: 500,
                      detail: '予期しないエラーが発生しました。',
                      instance: c.req.path,
                    } as const,
                    500,
                    { 'Content-Type': 'application/problem+json' },
                  ),
                ),
              ),
            ),
            Match.exhaustive,
          ),
      },
    ),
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
  Effect.runPromise(
    Effect.matchEffect(
      DeviceUseCase.deleteOtherDevices({ userId: c.var.userId, deviceId: c.var.deviceId }),
      {
        onSuccess: () => Effect.succeed(c.body(null, 204)),
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('DatabaseError', (failure) =>
              Effect.logError('データベースエラー', failure.cause).pipe(
                Effect.as(
                  c.json(
                    {
                      type: '/problems/internal-server-error',
                      title: 'Internal Server Error',
                      status: 500,
                      detail: '予期しないエラーが発生しました。',
                      instance: c.req.path,
                    } as const,
                    500,
                    { 'Content-Type': 'application/problem+json' },
                  ),
                ),
              ),
            ),
            Match.exhaustive,
          ),
      },
    ),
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
  return Effect.runPromise(
    Effect.matchEffect(DeviceUseCase.deleteDevice({ userId: c.var.userId, deviceId: data.id }), {
      onSuccess: () => Effect.succeed(c.body(null, 204)),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('DatabaseError', (failure) =>
            Effect.logError('データベースエラー', failure.cause).pipe(
              Effect.as(
                c.json(
                  {
                    type: '/problems/internal-server-error',
                    title: 'Internal Server Error',
                    status: 500,
                    detail: '予期しないエラーが発生しました。',
                    instance: c.req.path,
                  } as const,
                  500,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
          ),
          Match.exhaustive,
        ),
    }),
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
 *     U-->>H: UnauthorizedError
 *     H-->>C: 401 problem + Set-Cookie（Cookie を 2 つとも削除）
 *   else 2 段階認証がすでに有効
 *     U-->>H: ConflictError
 *     H-->>C: 409 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const postMeTotpRouteHandler: RouteHandler<typeof postMeTotpRoute, Env> = (c) =>
  Effect.runPromise(
    Effect.matchEffect(SecondFactorUseCase.createTotp({ userId: c.var.userId }), {
      onSuccess: (setup) =>
        Effect.succeed(c.json(TotpSetupSchema.parse(setup), 201, { 'Cache-Control': 'no-store' })),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('UnauthorizedError', (unauthorized) => {
            deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
            deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
            return Effect.succeed(
              c.json(
                {
                  type: '/problems/unauthorized',
                  title: 'Unauthorized',
                  status: 401,
                  detail: unauthorized.message,
                  instance: c.req.path,
                } as const,
                401,
                { 'Content-Type': 'application/problem+json' },
              ),
            )
          }),
          Match.tag('ConflictError', (conflict) =>
            Effect.succeed(
              c.json(
                {
                  type: '/problems/conflict',
                  title: 'Conflict',
                  status: 409,
                  detail: conflict.message,
                  instance: c.req.path,
                } as const,
                409,
                { 'Content-Type': 'application/problem+json' },
              ),
            ),
          ),
          Match.tag('DatabaseError', (failure) =>
            Effect.logError('データベースエラー', failure.cause).pipe(
              Effect.as(
                c.json(
                  {
                    type: '/problems/internal-server-error',
                    title: 'Internal Server Error',
                    status: 500,
                    detail: '予期しないエラーが発生しました。',
                    instance: c.req.path,
                  } as const,
                  500,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
          ),
          Match.exhaustive,
        ),
    }),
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
 *     U-->>H: ForbiddenError
 *     H-->>C: 403 problem
 *   else 進行中の設定が無い、またはすでに有効
 *     U-->>H: ConflictError
 *     H-->>C: 409 problem
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const putMeTotpRouteHandler: RouteHandler<typeof putMeTotpRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return Effect.runPromise(
    Effect.matchEffect(SecondFactorUseCase.updateTotp({ userId: c.var.userId, code: data.code }), {
      onSuccess: (issued) =>
        Effect.succeed(
          c.json(RecoveryCodesSchema.parse(issued), 200, { 'Cache-Control': 'no-store' }),
        ),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('ForbiddenError', (forbidden) =>
            Effect.succeed(
              c.json(
                {
                  type: '/problems/forbidden',
                  title: 'Forbidden',
                  status: 403,
                  detail: forbidden.message,
                  instance: c.req.path,
                } as const,
                403,
                { 'Content-Type': 'application/problem+json' },
              ),
            ),
          ),
          Match.tag('ConflictError', (conflict) =>
            Effect.succeed(
              c.json(
                {
                  type: '/problems/conflict',
                  title: 'Conflict',
                  status: 409,
                  detail: conflict.message,
                  instance: c.req.path,
                } as const,
                409,
                { 'Content-Type': 'application/problem+json' },
              ),
            ),
          ),
          Match.tag('DatabaseError', (failure) =>
            Effect.logError('データベースエラー', failure.cause).pipe(
              Effect.as(
                c.json(
                  {
                    type: '/problems/internal-server-error',
                    title: 'Internal Server Error',
                    status: 500,
                    detail: '予期しないエラーが発生しました。',
                    instance: c.req.path,
                  } as const,
                  500,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
          ),
          Match.exhaustive,
        ),
    }),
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
 *     U-->>H: ForbiddenError
 *     H-->>C: 403 problem
 *   else 2 段階認証が有効ではない
 *     U-->>H: ConflictError
 *     H-->>C: 409 problem
 *   else 間違ったコードが多すぎる
 *     U-->>H: TooManyRequestsError
 *     H-->>C: 429 problem + Retry-After
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const deleteMeTotpRouteHandler: RouteHandler<typeof deleteMeTotpRoute, Env> = (c) => {
  const data = c.req.valid('header')
  return Effect.runPromise(
    Effect.matchEffect(
      SecondFactorUseCase.deleteTotp({ userId: c.var.userId, code: data['Second-Factor-Code'] }),
      {
        onSuccess: () => Effect.succeed(c.body(null, 204)),
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('ForbiddenError', (forbidden) =>
              Effect.succeed(
                c.json(
                  {
                    type: '/problems/forbidden',
                    title: 'Forbidden',
                    status: 403,
                    detail: forbidden.message,
                    instance: c.req.path,
                  } as const,
                  403,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
            Match.tag('ConflictError', (conflict) =>
              Effect.succeed(
                c.json(
                  {
                    type: '/problems/conflict',
                    title: 'Conflict',
                    status: 409,
                    detail: conflict.message,
                    instance: c.req.path,
                  } as const,
                  409,
                  { 'Content-Type': 'application/problem+json' },
                ),
              ),
            ),
            Match.tag('TooManyRequestsError', (locked) =>
              Effect.succeed(
                c.json(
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
                    'Retry-After': String(locked.retryAfter),
                  },
                ),
              ),
            ),
            Match.tag('DatabaseError', (failure) =>
              Effect.logError('データベースエラー', failure.cause).pipe(
                Effect.as(
                  c.json(
                    {
                      type: '/problems/internal-server-error',
                      title: 'Internal Server Error',
                      status: 500,
                      detail: '予期しないエラーが発生しました。',
                      instance: c.req.path,
                    } as const,
                    500,
                    { 'Content-Type': 'application/problem+json' },
                  ),
                ),
              ),
            ),
            Match.exhaustive,
          ),
      },
    ),
  )
}
