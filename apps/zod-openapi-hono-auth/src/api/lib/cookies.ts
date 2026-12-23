import type { Context } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'

import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_MAX_AGE,
  SECOND_FACTOR_TOKEN_COOKIE,
  SECOND_FACTOR_TOKEN_MAX_AGE,
} from '@/api/constants'

/**
 * ログインの Cookie を 2 つ設定する。アクセストークンとリフレッシュトークン。
 *
 * どちらも `__Host-` Cookie（`prefix: 'host'`）で、ブラウザは `Secure`・`Path=/`・`Domain`
 * 無しのときだけ受け入れる。そのためサブドメインからは上書きできない。`HttpOnly` で
 * JavaScript から読めなくし、`SameSite=Strict` で他サイトが始めたリクエストには付けない。
 */
export function setSessionCookies(
  c: Context,
  tokens: { readonly accessToken: string; readonly refreshToken: string },
) {
  setCookie(c, ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: ACCESS_TOKEN_MAX_AGE,
  })
  setCookie(c, REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: REFRESH_TOKEN_MAX_AGE,
  })
}

/**
 * ログインの Cookie を 2 つとも削除する（ログアウト時、退会時、パスワードの再設定時、検証を
 * 通らなくなったとき）。
 */
export function deleteSessionCookies(c: Context) {
  deleteCookie(c, ACCESS_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
  deleteCookie(c, REFRESH_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
}

/**
 * 2 段階目のトークンの Cookie を設定する。ログインの 1 段階目（パスワード・GitHub・Google）を
 * 通ったブラウザに渡し、2 段階目のリクエストで戻ってくる。
 *
 * 属性はログインの Cookie と同じ（`__Host-`・`HttpOnly`・`Secure`・`SameSite=Strict`）で、
 * 有効期間は 10 分。この Cookie だけではログインにならない。
 */
export function setSecondFactorCookie(c: Context, login: { readonly secondFactorToken: string }) {
  setCookie(c, SECOND_FACTOR_TOKEN_COOKIE, login.secondFactorToken, {
    prefix: 'host',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: SECOND_FACTOR_TOKEN_MAX_AGE,
  })
}

/** 2 段階目のトークンの Cookie を削除する（2 段階目を通ってログインが終わったとき）。 */
export function deleteSecondFactorCookie(c: Context) {
  deleteCookie(c, SECOND_FACTOR_TOKEN_COOKIE, { prefix: 'host', secure: true, path: '/' })
}
