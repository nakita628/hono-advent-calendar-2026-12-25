import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'
import { deleteCookie, setCookie } from 'hono/cookie'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
  SECOND_FACTOR_TOKEN_COOKIE,
  SECOND_FACTOR_TOKEN_MAX_AGE,
} from '@/api/constants'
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
 * 2 段階認証が有効なユーザーには 202 を返す。ログインの Cookie は付けず、2 段階目のトークン（これも
 * HttpOnly の Cookie）だけを付ける。`POST /api/session/second-factor` がログインを終える。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as postSessionRouteHandler
 *   participant U as SessionUseCase
 *   C->>H: POST /api/session { email, password }
 *   H->>U: createSession
 *   alt ログインした
 *     U-->>H: user, accessToken, refreshToken
 *     H-->>C: 201 user + Set-Cookie（__Host-access_token, __Host-refresh_token）
 *   else 2 段階目が残っている
 *     U-->>H: secondFactor, secondFactorToken
 *     H-->>C: 202 { secondFactor } + Set-Cookie（__Host-second_factor_token）
 *   else アドレスかパスワードが違う
 *     U-->>H: UnauthorizedError
 *     H-->>C: 401 problem
 *   else 同じアドレスへの試行が多すぎる
 *     U-->>H: TooManyRequestsError
 *     H-->>C: 429 problem + Retry-After
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const postSessionRouteHandler: RouteHandler<typeof postSessionRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return Effect.runPromise(
    Effect.matchEffect(
      SessionUseCase.createSession({
        email: data.email,
        password: data.password,
        userAgent: c.var.userAgent,
      }),
      {
        // 2 つの応答（201 と 202）は型が違う。`Effect.sync` を 1 つにすると、どちらかの応答を持つ
        // 1 つの Effect になる。`return Effect.succeed(...)` を 2 つ書くと、型の合わない 2 つの
        // Effect になってしまう。
        onSuccess: (session) =>
          Effect.sync(() => {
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
          }),
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('UnauthorizedError', (unauthorized) =>
              Effect.succeed(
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
              ),
            ),
            Match.tag('TooManyRequestsError', (limited) =>
              Effect.succeed(
                c.json(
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
                    'Retry-After': String(limited.retryAfter),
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

/**
 * DELETE /api/session: ログアウトする。
 *
 * リフレッシュトークンのログインを終わらせ、両方の Cookie を削除する。公開の操作なので、トークンの
 * 期限が切れていても動き、終わらせるログインが無くても成功する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as deleteSessionRouteHandler
 *   participant U as SessionUseCase
 *   C->>H: DELETE /api/session（Cookie: __Host-refresh_token）
 *   H->>U: deleteSession
 *   alt 完了
 *     U-->>H: 完了
 *     H-->>C: 204 + Set-Cookie（Cookie を 2 つとも削除）
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem（Cookie は残るので、ログアウトをやり直せる）
 *   end
 * ```
 */
export const deleteSessionRouteHandler: RouteHandler<typeof deleteSessionRoute, Env> = (c) => {
  const data = c.req.valid('cookie')
  return Effect.runPromise(
    Effect.matchEffect(
      SessionUseCase.deleteSession({ refreshToken: data['__Host-refresh_token'] }),
      {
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
      },
    ),
  )
}

/**
 * POST /api/session/second-factor: ログインの 2 段階目。
 *
 * 2 段階目のトークンの Cookie が、1 段階目を通ったのが誰かを表す。コードは、その人が認証アプリ
 * （またはリカバリーコード）を持っていることを示す。コードを間違えても Cookie はそのままなので、
 * トークンの期限が切れるか 2 段階目がロックされるまで、入力し直せる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as postSessionSecondFactorRouteHandler
 *   participant U as SecondFactorUseCase
 *   C->>H: POST /api/session/second-factor { code }（Cookie: __Host-second_factor_token）
 *   H->>U: createSessionSecondFactor
 *   alt ログインした
 *     U-->>H: user, accessToken, refreshToken
 *     H-->>C: 201 user + Set-Cookie（ログインの Cookie を設定し、2 段階目のトークンを削除）
 *   else 1 段階目を通っていない、またはコードが違う
 *     U-->>H: UnauthorizedError
 *     H-->>C: 401 problem
 *   else 間違ったコードが多すぎる
 *     U-->>H: TooManyRequestsError
 *     H-->>C: 429 problem + Retry-After
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const postSessionSecondFactorRouteHandler: RouteHandler<
  typeof postSessionSecondFactorRoute,
  Env
> = (c) => {
  const data = { ...c.req.valid('json'), ...c.req.valid('cookie') }
  return Effect.runPromise(
    Effect.matchEffect(
      SecondFactorUseCase.createSessionSecondFactor({
        secondFactorToken: data['__Host-second_factor_token'],
        code: data.code,
        userAgent: c.var.userAgent,
      }),
      {
        onSuccess: (session) => {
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
          return Effect.succeed(
            c.json(UserSchema.parse(session.user), 201, { 'Cache-Control': 'no-store' }),
          )
        },
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('UnauthorizedError', (unauthorized) =>
              Effect.succeed(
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
