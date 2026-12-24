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
import { ConflictError, OauthProviderError, UnauthorizedError } from '@/api/errors'
import type { Env } from '@/api/lib'
import type {
  getOauthGithubCallbackRoute,
  getOauthGithubRoute,
  getOauthGoogleCallbackRoute,
  getOauthGoogleRoute,
} from '@/api/routes'
import * as OauthUseCase from '@/api/usecases'

// 認可リクエストの `state` と PKCE の verifier の Cookie は、`Strict` ではなく `SameSite=Lax` に
// する。コールバックはプロバイダーから始まる画面遷移なので、`Strict` の Cookie は送られてこない。
// 有効期間は 10 分で、コールバックが 1 度だけ使って削除する。

/**
 * GET /api/oauth/github: GitHub ログインを始める。
 *
 * `state` と PKCE の verifier を Cookie に保持し、ブラウザを GitHub に送る。
 * GitHub への 302 + Set-Cookie（`__Host-oauth_state`、`__Host-oauth_verifier`）。応答は
 * キャッシュさせない（`Cache-Control: no-store`）。
 */
export const getOauthGithubRouteHandler: RouteHandler<typeof getOauthGithubRoute, Env> = async (
  c,
) => {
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
 * GET /api/oauth/github/callback: GitHub からのコールバック。
 *
 * ログインして画面に戻る。トークンは Cookie に設定し、URL には入れない。ユーザーが対処
 * できる失敗は `/?error=oauth` に戻し、画面で説明する。認可リクエストの 2 つの Cookie は
 * 1 度だけ使い、成功しても失敗しても削除する。応答はキャッシュさせない
 * （`Cache-Control: no-store`）。
 *
 * - ログインできた: / への 302 + Set-Cookie（`__Host-access_token`、`__Host-refresh_token`）
 * - 2 段階目が残っている: /second-factor への 302 + Set-Cookie（`__Host-second_factor_token`）
 * - UnauthorizedError / ConflictError / OauthProviderError: /?error=oauth への 302
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const getOauthGithubCallbackRouteHandler: RouteHandler<
  typeof getOauthGithubCallbackRoute,
  Env
> = async (c) => {
  const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }
  c.header('Cache-Control', 'no-store')
  deleteCookie(c, OAUTH_STATE_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, OAUTH_VERIFIER_COOKIE, { prefix: 'host', secure: true, path: '/' })
  try {
    const session = await OauthUseCase.createGithubSession({
      code: data.code,
      state: data.state,
      expectedState: data['__Host-oauth_state'],
      verifier: data['__Host-oauth_verifier'],
      redirectUri: new URL('/api/oauth/github/callback', c.req.url).href,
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
      return c.redirect('/second-factor', 302)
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
    return c.redirect('/', 302)
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ConflictError) {
      return c.redirect('/?error=oauth', 302)
    }
    if (error instanceof OauthProviderError) {
      console.error('github エラー', error.cause)
      return c.redirect('/?error=oauth', 302)
    }
    throw error
  }
}

/**
 * GET /api/oauth/google: Google ログインを始める。
 *
 * `state` と PKCE の verifier を Cookie に保持し、ブラウザを Google に送る。
 * Google への 302 + Set-Cookie（`__Host-oauth_state`、`__Host-oauth_verifier`）。応答は
 * キャッシュさせない（`Cache-Control: no-store`）。
 */
export const getOauthGoogleRouteHandler: RouteHandler<typeof getOauthGoogleRoute, Env> = async (
  c,
) => {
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
 * GET /api/oauth/google/callback: Google からのコールバック。
 *
 * ログインして画面に戻る。トークンは Cookie に設定し、URL には入れない。ユーザーが対処
 * できる失敗は `/?error=oauth` に戻し、画面で説明する。認可リクエストの 2 つの Cookie は
 * 1 度だけ使い、成功しても失敗しても削除する。応答はキャッシュさせない
 * （`Cache-Control: no-store`）。
 *
 * - ログインできた: / への 302 + Set-Cookie（`__Host-access_token`、`__Host-refresh_token`）
 * - 2 段階目が残っている: /second-factor への 302 + Set-Cookie（`__Host-second_factor_token`）
 * - UnauthorizedError / ConflictError / OauthProviderError: /?error=oauth への 302
 * - それ以外（DatabaseError など）: `app.onError` まで投げる。500 problem
 */
export const getOauthGoogleCallbackRouteHandler: RouteHandler<
  typeof getOauthGoogleCallbackRoute,
  Env
> = async (c) => {
  const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }
  c.header('Cache-Control', 'no-store')
  deleteCookie(c, OAUTH_STATE_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, OAUTH_VERIFIER_COOKIE, { prefix: 'host', secure: true, path: '/' })
  try {
    const session = await OauthUseCase.createGoogleSession({
      code: data.code,
      state: data.state,
      expectedState: data['__Host-oauth_state'],
      verifier: data['__Host-oauth_verifier'],
      redirectUri: new URL('/api/oauth/google/callback', c.req.url).href,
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
      return c.redirect('/second-factor', 302)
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
    return c.redirect('/', 302)
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ConflictError) {
      return c.redirect('/?error=oauth', 302)
    }
    if (error instanceof OauthProviderError) {
      console.error('google エラー', error.cause)
      return c.redirect('/?error=oauth', 302)
    }
    throw error
  }
}
