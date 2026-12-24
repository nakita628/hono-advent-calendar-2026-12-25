import type { RouteHandler } from '@hono/zod-openapi'
import { Effect, Match } from 'effect'
import { deleteCookie, setCookie } from 'hono/cookie'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  OAUTH_COOKIE_MAX_AGE,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
  SECOND_FACTOR_TOKEN_COOKIE,
  SECOND_FACTOR_TOKEN_MAX_AGE,
} from '@/api/constants'
import type { Env } from '@/api/lib'
import type {
  getOauthGithubCallbackRoute,
  getOauthGithubRoute,
  getOauthGoogleCallbackRoute,
  getOauthGoogleRoute,
} from '@/api/routes'
import * as OauthUseCase from '@/api/usecases'

/**
 * GET /api/oauth/github: GitHub ログインを始める。
 *
 * `state` と PKCE の verifier を Cookie に保持し、ブラウザを GitHub に送る。Cookie は
 * `Strict` ではなく `SameSite=Lax` にする。コールバックは GitHub から始まる画面遷移なので、
 * `Strict` の Cookie は送られてこない。有効期間は 10 分で、コールバックが削除する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as getOauthGithubRouteHandler
 *   participant U as OauthUseCase
 *   C->>H: GET /api/oauth/github
 *   H->>U: createGithubAuthorization
 *   U-->>H: url, state, verifier
 *   H-->>C: 302（GitHub へ）+ Set-Cookie（__Host-oauth_state, __Host-oauth_verifier）
 * ```
 */
export const getOauthGithubRouteHandler: RouteHandler<typeof getOauthGithubRoute, Env> = async (
  c,
) => {
  // 認可を始めるところは失敗しない。Effect を実行し、あとは普通のコードで書く。
  const authorization = await Effect.runPromise(
    OauthUseCase.createGithubAuthorization({
      redirectUri: new URL('/api/oauth/github/callback', c.req.url).href,
    }),
  )
  c.header('Cache-Control', 'no-store')
  setCookie(c, OAUTH_STATE_COOKIE, authorization.state, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
  setCookie(c, OAUTH_VERIFIER_COOKIE, authorization.verifier, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
  return c.redirect(authorization.url, 302)
}

/**
 * GET /api/oauth/github/callback: GitHub からのコールバック。
 *
 * ログインして画面に戻る。トークンは Cookie に設定し、URL には入れない。ユーザーが対処できる失敗は
 * `/?error=oauth` に戻し、画面で説明する。認可リクエストの 2 つの Cookie は 1 度だけ使い、
 * 成功しても失敗しても削除する。
 *
 * 2 段階認証が有効なユーザーにとって、GitHub は 1 段階目でしかない。2 段階目のトークンを Cookie に
 * 設定し、コードを入力する `/second-factor` へブラウザを送る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as getOauthGithubCallbackRouteHandler
 *   participant U as OauthUseCase
 *   C->>H: GET /api/oauth/github/callback?code&state（Cookie: state, verifier）
 *   H->>U: createGithubSession
 *   alt ログインした
 *     U-->>H: accessToken, refreshToken
 *     H-->>C: 302（/ へ）+ Set-Cookie（__Host-access_token, __Host-refresh_token）
 *   else 2 段階目が残っている
 *     U-->>H: secondFactorToken
 *     H-->>C: 302（/second-factor へ）+ Set-Cookie（__Host-second_factor_token）
 *   else UnauthorizedError / ConflictError / OauthProviderError
 *     U-->>H: 失敗
 *     H-->>C: 302（/?error=oauth へ）
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const getOauthGithubCallbackRouteHandler: RouteHandler<
  typeof getOauthGithubCallbackRoute,
  Env
> = (c) => {
  const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }
  c.header('Cache-Control', 'no-store')
  deleteCookie(c, OAUTH_STATE_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, OAUTH_VERIFIER_COOKIE, { prefix: 'host', secure: true, path: '/' })
  return Effect.runPromise(
    Effect.matchEffect(
      OauthUseCase.createGithubSession({
        code: data.code,
        state: data.state,
        expectedState: data['__Host-oauth_state'],
        verifier: data['__Host-oauth_verifier'],
        redirectUri: new URL('/api/oauth/github/callback', c.req.url).href,
        userAgent: c.var.userAgent,
      }),
      {
        onSuccess: (session) => {
          if (session.type === 'second-factor') {
            setCookie(c, SECOND_FACTOR_TOKEN_COOKIE, session.secondFactorToken, {
              prefix: 'host',
              httpOnly: true,
              secure: true,
              sameSite: 'Strict',
              path: '/',
              maxAge: SECOND_FACTOR_TOKEN_MAX_AGE,
            })
            return Effect.succeed(c.redirect('/second-factor', 302))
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
          return Effect.succeed(c.redirect('/', 302))
        },
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('UnauthorizedError', () => Effect.succeed(c.redirect('/?error=oauth', 302))),
            Match.tag('ConflictError', () => Effect.succeed(c.redirect('/?error=oauth', 302))),
            Match.tag('OauthProviderError', (failure) =>
              Effect.logError('github エラー', failure.cause).pipe(
                Effect.as(c.redirect('/?error=oauth', 302)),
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
 * GET /api/oauth/google: Google ログインを始める。
 *
 * `state` と PKCE の verifier を Cookie に保持し、ブラウザを Google に送る。Cookie は
 * `Strict` ではなく `SameSite=Lax` にする。コールバックは Google から始まる画面遷移なので、
 * `Strict` の Cookie は送られてこない。有効期間は 10 分で、コールバックが削除する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as getOauthGoogleRouteHandler
 *   participant U as OauthUseCase
 *   C->>H: GET /api/oauth/google
 *   H->>U: createGoogleAuthorization
 *   U-->>H: url, state, verifier
 *   H-->>C: 302（Google へ）+ Set-Cookie（__Host-oauth_state, __Host-oauth_verifier）
 * ```
 */
export const getOauthGoogleRouteHandler: RouteHandler<typeof getOauthGoogleRoute, Env> = async (
  c,
) => {
  // 認可を始めるところは失敗しない。Effect を実行し、あとは普通のコードで書く。
  const authorization = await Effect.runPromise(
    OauthUseCase.createGoogleAuthorization({
      redirectUri: new URL('/api/oauth/google/callback', c.req.url).href,
    }),
  )
  c.header('Cache-Control', 'no-store')
  setCookie(c, OAUTH_STATE_COOKIE, authorization.state, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
  setCookie(c, OAUTH_VERIFIER_COOKIE, authorization.verifier, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
  return c.redirect(authorization.url, 302)
}

/**
 * GET /api/oauth/google/callback: Google からのコールバック。
 *
 * ログインして画面に戻る。トークンは Cookie に設定し、URL には入れない。ユーザーが対処できる失敗は
 * `/?error=oauth` に戻し、画面で説明する。認可リクエストの 2 つの Cookie は 1 度だけ使い、
 * 成功しても失敗しても削除する。
 *
 * 2 段階認証が有効なユーザーにとって、Google は 1 段階目でしかない。2 段階目のトークンを Cookie に
 * 設定し、コードを入力する `/second-factor` へブラウザを送る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as getOauthGoogleCallbackRouteHandler
 *   participant U as OauthUseCase
 *   C->>H: GET /api/oauth/google/callback?code&state（Cookie: state, verifier）
 *   H->>U: createGoogleSession
 *   alt ログインした
 *     U-->>H: accessToken, refreshToken
 *     H-->>C: 302（/ へ）+ Set-Cookie（__Host-access_token, __Host-refresh_token）
 *   else 2 段階目が残っている
 *     U-->>H: secondFactorToken
 *     H-->>C: 302（/second-factor へ）+ Set-Cookie（__Host-second_factor_token）
 *   else UnauthorizedError / ConflictError / OauthProviderError
 *     U-->>H: 失敗
 *     H-->>C: 302（/?error=oauth へ）
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     H-->>C: 500 problem
 *   end
 * ```
 */
export const getOauthGoogleCallbackRouteHandler: RouteHandler<
  typeof getOauthGoogleCallbackRoute,
  Env
> = (c) => {
  const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }
  c.header('Cache-Control', 'no-store')
  deleteCookie(c, OAUTH_STATE_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, OAUTH_VERIFIER_COOKIE, { prefix: 'host', secure: true, path: '/' })
  return Effect.runPromise(
    Effect.matchEffect(
      OauthUseCase.createGoogleSession({
        code: data.code,
        state: data.state,
        expectedState: data['__Host-oauth_state'],
        verifier: data['__Host-oauth_verifier'],
        redirectUri: new URL('/api/oauth/google/callback', c.req.url).href,
        userAgent: c.var.userAgent,
      }),
      {
        onSuccess: (session) => {
          if (session.type === 'second-factor') {
            setCookie(c, SECOND_FACTOR_TOKEN_COOKIE, session.secondFactorToken, {
              prefix: 'host',
              httpOnly: true,
              secure: true,
              sameSite: 'Strict',
              path: '/',
              maxAge: SECOND_FACTOR_TOKEN_MAX_AGE,
            })
            return Effect.succeed(c.redirect('/second-factor', 302))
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
          return Effect.succeed(c.redirect('/', 302))
        },
        onFailure: (error) =>
          Match.value(error).pipe(
            Match.tag('UnauthorizedError', () => Effect.succeed(c.redirect('/?error=oauth', 302))),
            Match.tag('ConflictError', () => Effect.succeed(c.redirect('/?error=oauth', 302))),
            Match.tag('OauthProviderError', (failure) =>
              Effect.logError('google エラー', failure.cause).pipe(
                Effect.as(c.redirect('/?error=oauth', 302)),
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
