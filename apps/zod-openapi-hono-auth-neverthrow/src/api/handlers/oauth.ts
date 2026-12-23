import type { RouteHandler } from '@hono/zod-openapi'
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
 * GET /api/oauth/github: ブラウザを GitHub の認可ページへ送る。
 *
 * `state` と PKCE の verifier は、コールバックまで Cookie に残す。Cookie は `Strict` ではなく
 * `SameSite=Lax`。コールバックは GitHub から始まるページ遷移なので、`Strict` の Cookie は付いて
 * こない。有効期限は 10 分。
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
  // 認可の開始は失敗しないので、分ける `Result` が無い。
  const authorization = await OauthUseCase.createGithubAuthorization({
    redirectUri: new URL('/api/oauth/github/callback', c.req.url).href,
  })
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
 * GET /api/oauth/github/callback: GitHub のコールバックでログインし、ページに戻る。
 *
 * トークンは Cookie に入れ、URL には決して入れない。ユーザーが対処できる失敗は `/?error=oauth` に
 * 戻し、ページが説明する。認可リクエストの 2 つの Cookie は 1 回限りで、成功しても失敗しても
 * 削除する。
 *
 * 2 段階認証が有効なユーザーにとって、GitHub は 1 段階目でしかない。ログインの Cookie は付けず、
 * 2 段階目のトークンだけを付けて、コードを入力する `/second-factor` へ送る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as getOauthGithubCallbackRouteHandler
 *   participant U as OauthUseCase
 *   C->>H: GET /api/oauth/github/callback?code&state（Cookie: state, verifier）
 *   H->>U: createGithubSession
 *   alt ログインした
 *     U-->>H: session: accessToken, refreshToken
 *     H-->>C: 302（/ へ）+ Set-Cookie（__Host-access_token, __Host-refresh_token）
 *   else 2 段階目が残っている
 *     U-->>H: secondFactor: secondFactorToken
 *     H-->>C: 302（/second-factor へ）+ Set-Cookie（__Host-second_factor_token）
 *   else 自分が始めたコールバックではない、確認済みのアドレスが無い、またはアドレスが登録済み
 *     U-->>H: OauthCallbackRejected / EmailNotVerified / EmailAlreadyRegistered
 *     H-->>C: 302（/?error=oauth へ）
 *   else GitHub の応答が想定外
 *     U-->>H: OauthProviderError
 *     H-->>C: 302（/?error=oauth へ。原因はログに出す）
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
  return OauthUseCase.createGithubSession({
    code: data.code,
    state: data.state,
    expectedState: data['__Host-oauth_state'],
    verifier: data['__Host-oauth_verifier'],
    redirectUri: new URL('/api/oauth/github/callback', c.req.url).href,
  }).match(
    (result) => {
      switch (result.type) {
        case 'secondFactor':
          setCookie(c, SECOND_FACTOR_TOKEN_COOKIE, result.secondFactorToken, {
            prefix: 'host',
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: SECOND_FACTOR_TOKEN_MAX_AGE,
          })
          return c.redirect('/second-factor', 302)
        case 'session':
          setCookie(c, ACCESS_TOKEN_COOKIE, result.accessToken, {
            prefix: 'host',
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: ACCESS_TOKEN_MAX_AGE,
          })
          setCookie(c, REFRESH_TOKEN_COOKIE, result.refreshToken, {
            prefix: 'host',
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: REFRESH_TOKEN_MAX_AGE,
          })
          return c.redirect('/', 302)
      }
    },
    (error) => {
      switch (error.type) {
        case 'OauthCallbackRejected':
        case 'EmailNotVerified':
        case 'EmailAlreadyRegistered':
          return c.redirect('/?error=oauth', 302)
        case 'OauthProviderError':
          // oxlint-disable-next-line no-console
          console.error('github エラー', error.cause)
          return c.redirect('/?error=oauth', 302)
        case 'DatabaseError':
          // oxlint-disable-next-line no-console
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
 * GET /api/oauth/google: ブラウザを Google の認可ページへ送る。
 *
 * GitHub ログインと同じく、`state` と PKCE の verifier はコールバックまで Cookie に残す。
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
  // 認可の開始は失敗しないので、分ける `Result` が無い。
  const authorization = await OauthUseCase.createGoogleAuthorization({
    redirectUri: new URL('/api/oauth/google/callback', c.req.url).href,
  })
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
 * GET /api/oauth/google/callback: Google のコールバックでログインし、ページに戻る。
 *
 * GitHub のコールバックと同じ。違うのは、呼ぶ usecase が Google 用であることだけ。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as ブラウザ
 *   participant H as getOauthGoogleCallbackRouteHandler
 *   participant U as OauthUseCase
 *   C->>H: GET /api/oauth/google/callback?code&state（Cookie: state, verifier）
 *   H->>U: createGoogleSession
 *   alt ログインした
 *     U-->>H: session: accessToken, refreshToken
 *     H-->>C: 302（/ へ）+ Set-Cookie（__Host-access_token, __Host-refresh_token）
 *   else 2 段階目が残っている
 *     U-->>H: secondFactor: secondFactorToken
 *     H-->>C: 302（/second-factor へ）+ Set-Cookie（__Host-second_factor_token）
 *   else 自分が始めたコールバックではない、確認済みのアドレスが無い、またはアドレスが登録済み
 *     U-->>H: OauthCallbackRejected / EmailNotVerified / EmailAlreadyRegistered
 *     H-->>C: 302（/?error=oauth へ）
 *   else Google の応答が想定外
 *     U-->>H: OauthProviderError
 *     H-->>C: 302（/?error=oauth へ。原因はログに出す）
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
  return OauthUseCase.createGoogleSession({
    code: data.code,
    state: data.state,
    expectedState: data['__Host-oauth_state'],
    verifier: data['__Host-oauth_verifier'],
    redirectUri: new URL('/api/oauth/google/callback', c.req.url).href,
  }).match(
    (result) => {
      switch (result.type) {
        case 'secondFactor':
          setCookie(c, SECOND_FACTOR_TOKEN_COOKIE, result.secondFactorToken, {
            prefix: 'host',
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: SECOND_FACTOR_TOKEN_MAX_AGE,
          })
          return c.redirect('/second-factor', 302)
        case 'session':
          setCookie(c, ACCESS_TOKEN_COOKIE, result.accessToken, {
            prefix: 'host',
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: ACCESS_TOKEN_MAX_AGE,
          })
          setCookie(c, REFRESH_TOKEN_COOKIE, result.refreshToken, {
            prefix: 'host',
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: REFRESH_TOKEN_MAX_AGE,
          })
          return c.redirect('/', 302)
      }
    },
    (error) => {
      switch (error.type) {
        case 'OauthCallbackRejected':
        case 'EmailNotVerified':
        case 'EmailAlreadyRegistered':
          return c.redirect('/?error=oauth', 302)
        case 'OauthProviderError':
          // oxlint-disable-next-line no-console
          console.error('google エラー', error.cause)
          return c.redirect('/?error=oauth', 302)
        case 'DatabaseError':
          // oxlint-disable-next-line no-console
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
