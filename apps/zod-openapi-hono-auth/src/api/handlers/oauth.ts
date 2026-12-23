import type { RouteHandler } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'

import { OAUTH_COOKIE_MAX_AGE, OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE } from '@/api/constants'
import { ConflictError, OauthProviderError, UnauthorizedError } from '@/api/errors'
import type { Env } from '@/api/lib'
import { setSecondFactorCookie, setSessionCookies } from '@/api/lib'
import type {
  getOauthGithubCallbackRoute,
  getOauthGithubRoute,
  getOauthGoogleCallbackRoute,
  getOauthGoogleRoute,
} from '@/api/routes'
import * as OauthUseCase from '@/api/usecases'

type OauthCookies = {
  /** 認可リクエストの `state` */
  readonly state: string
  /** PKCE の verifier */
  readonly verifier: string
}

/**
 * 認可リクエストの `state` と PKCE の verifier を Cookie に保持する。
 *
 * Cookie は `Strict` ではなく `SameSite=Lax` にする。コールバックはプロバイダーから始まる
 * 画面遷移なので、`Strict` の Cookie は送られてこない。有効期間は 10 分で、コールバックが
 * 削除する。
 */
function setOauthCookies(c: Context, cookies: OauthCookies) {
  setCookie(c, OAUTH_STATE_COOKIE, cookies.state, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
  setCookie(c, OAUTH_VERIFIER_COOKIE, cookies.verifier, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
}

/** 認可リクエストの Cookie を 2 つとも削除する。コールバックで 1 度だけ使う。 */
function deleteOauthCookies(c: Context) {
  deleteCookie(c, OAUTH_STATE_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, OAUTH_VERIFIER_COOKIE, { prefix: 'host', secure: true, path: '/' })
}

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
  setOauthCookies(c, authorization)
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
  deleteOauthCookies(c)
  try {
    const session = await OauthUseCase.createGithubSession({
      code: data.code,
      state: data.state,
      expectedState: data['__Host-oauth_state'],
      verifier: data['__Host-oauth_verifier'],
      redirectUri: new URL('/api/oauth/github/callback', c.req.url).href,
    })
    if (session.type === 'second-factor') {
      setSecondFactorCookie(c, session)
      return c.redirect('/second-factor', 302)
    }
    setSessionCookies(c, session)
    return c.redirect('/', 302)
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ConflictError) {
      return c.redirect('/?error=oauth', 302)
    }
    if (error instanceof OauthProviderError) {
      // oxlint-disable-next-line no-console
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
  setOauthCookies(c, authorization)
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
  deleteOauthCookies(c)
  try {
    const session = await OauthUseCase.createGoogleSession({
      code: data.code,
      state: data.state,
      expectedState: data['__Host-oauth_state'],
      verifier: data['__Host-oauth_verifier'],
      redirectUri: new URL('/api/oauth/google/callback', c.req.url).href,
    })
    if (session.type === 'second-factor') {
      setSecondFactorCookie(c, session)
      return c.redirect('/second-factor', 302)
    }
    setSessionCookies(c, session)
    return c.redirect('/', 302)
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ConflictError) {
      return c.redirect('/?error=oauth', 302)
    }
    if (error instanceof OauthProviderError) {
      // oxlint-disable-next-line no-console
      console.error('google エラー', error.cause)
      return c.redirect('/?error=oauth', 302)
    }
    throw error
  }
}
