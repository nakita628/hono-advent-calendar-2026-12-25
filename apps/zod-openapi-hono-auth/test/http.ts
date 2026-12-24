/**
 * サーバーを立てずに Hono の app へリクエストを送る（`app.request`）。同一 origin のブラウザと
 * 同じ送り方をする。
 */
import { createId } from '@paralleldrive/cuid2'

import { app } from '@/api'
import * as JwtService from '@/api/services/jwt'

import { signTestJwt } from './jwt.ts'

/** `app.request` がパスに付ける origin。 */
const ORIGIN = 'http://localhost'

// handler が `waitUntil` に渡した仕事（応答の後に続く仕事）。
const background: Promise<unknown>[] = []

/**
 * Workers の実行コンテキストの代わり。`app.request` には実行コンテキストが無いので、
 * `waitUntil` に渡された仕事をここに集める。
 */
export const executionCtx = {
  waitUntil(work: Promise<unknown>) {
    background.push(work)
  },
  passThroughOnException() {},
  props: {},
}

/** 応答の後に続く仕事（`waitUntil`）がすべて終わるまで待つ。 */
export async function settleBackground() {
  await Promise.all(background.splice(0))
}

type SendInput = {
  /** JSON の本文。省略すると本文なしで送る */
  readonly json?: unknown
  /** 送る Cookie。キーは通信上の名前 */
  readonly cookies?: Readonly<Record<string, string>>
  /** 追加のヘッダー。この関数が付けるヘッダーを上書きする */
  readonly headers?: Readonly<Record<string, string>>
}

/** 同一 origin からリクエストを送る。 */
export async function send(method: string, path: string, input: SendInput = {}) {
  const cookie = Object.entries(input.cookies ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  return app.request(
    path,
    {
      method,
      headers: {
        Origin: ORIGIN,
        ...(input.json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie === '' ? {} : { Cookie: cookie }),
        ...input.headers,
      },
      ...(input.json === undefined ? {} : { body: JSON.stringify(input.json) }),
    },
    {},
    executionCtx,
  )
}

/** すべての 500 が返す problem document。 */
export function internalServerProblem(instance: string) {
  return {
    type: '/problems/internal-server-error',
    title: 'Internal Server Error',
    status: 500,
    detail: '予期しないエラーが発生しました。',
    instance,
  }
}

/** 検証を通らないリクエストに返す problem document。 */
export function validationProblem(
  instance: string,
  errors: readonly { readonly field: string; readonly message: string }[],
) {
  return {
    type: '/problems/validation-failed',
    title: 'Validation Failed',
    status: 422,
    detail: 'リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。',
    instance,
    errors,
  }
}

/** 試行が多すぎるときに返す problem document。既定は、2 段階目がロックされているときの説明。 */
export function tooManyRequestsProblem(
  instance: string,
  detail = 'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。',
) {
  return {
    type: '/problems/too-many-requests',
    title: 'Too Many Requests',
    status: 429,
    detail,
    instance,
  }
}

/** ログイン中のユーザーからではないリクエストに返す problem document。 */
export function unauthorizedProblem(instance: string, detail = 'ログインしていません。') {
  return { type: '/problems/unauthorized', title: 'Unauthorized', status: 401, detail, instance }
}

/** ログインの 2 つの Cookie を消す Set-Cookie ヘッダー。 */
export const DELETED_SESSION_COOKIES = [
  '__Host-access_token=; Max-Age=0; Path=/; Secure',
  '__Host-refresh_token=; Max-Age=0; Path=/; Secure',
]

/** ログインの 2 つの Cookie を設定する Set-Cookie ヘッダー。 */
export function sessionCookies(tokens: {
  readonly accessToken: string
  readonly refreshToken: string
}) {
  return [
    `__Host-access_token=${tokens.accessToken}; Max-Age=300; Path=/; HttpOnly; Secure; SameSite=Strict`,
    `__Host-refresh_token=${tokens.refreshToken}; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Strict`,
  ]
}

/** 2 段階目のトークンの Cookie を設定する Set-Cookie ヘッダー。 */
export function secondFactorCookie(secondFactorToken: string) {
  return `__Host-second_factor_token=${secondFactorToken}; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Strict`
}

/** 2 段階目のトークンの Cookie を消す Set-Cookie ヘッダー。 */
export const DELETED_SECOND_FACTOR_COOKIE = '__Host-second_factor_token=; Max-Age=0; Path=/; Secure'

/** ログイン中のユーザー。ID、端末の ID と、middleware を通るアクセストークンの Cookie。 */
export async function login() {
  const userId = createId()
  const deviceId = createId()
  const accessToken = await JwtService.signAccessToken({ userId, deviceId })
  return { userId, deviceId, cookies: { '__Host-access_token': accessToken } }
}

/** 署名は正しいが、1 分前に期限が切れたアクセストークン。 */
export function signExpiredAccessToken() {
  const now = Math.floor(Date.now() / 1000)
  return signTestJwt({
    typ: 'at+jwt',
    claims: {
      iss: 'zod-openapi-hono-auth',
      aud: 'zod-openapi-hono-auth-api',
      sub: createId(),
      sid: createId(),
      iat: now - 360,
      exp: now - 60,
    },
  })
}
