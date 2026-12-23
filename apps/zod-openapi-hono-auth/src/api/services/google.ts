import * as z from 'zod'

import { OauthProviderError } from '@/api/errors'
import { env } from '@/data'

// Google のトークンエンドポイントの応答のうち、使う部分。
const GoogleTokenSchema = z.object({ access_token: z.string() })

// Google userinfo の応答のうち、使う部分。`sub` はアカウント ID で、変わることがない。
const GoogleUserSchema = z.object({
  sub: z.string(),
  name: z.string().optional(),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
})

type CreateGoogleAuthorizationInput = {
  /** Google から戻ってくる URL（コールバック） */
  readonly redirectUri: string
}

/**
 * Google の認可ページの URL を、新しい `state` と PKCE の verifier とともに作る。
 * DB にはアクセスしない。
 *
 * `state`（256 ビットの乱数）はコールバックをこのブラウザに結び付ける。handler が Cookie に
 * 保存し、コールバックは同じ値を持ち帰らなければならない。PKCE の verifier（256 ビットの乱数）も
 * Cookie に残し、Google に送るのはその SHA-256 ハッシュ（`code_challenge`、S256）だけにする。
 * そのため、認可コードが盗まれても verifier が無ければ交換できない。
 *
 * @returns `url`（ブラウザの送り先）と、Cookie に保存する `state` / `verifier`
 */
export async function createGoogleAuthorization(input: CreateGoogleAuthorizationInput) {
  const state = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const verifier = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const query = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: new Uint8Array(digest).toBase64({ alphabet: 'base64url', omitPadding: true }),
    code_challenge_method: 'S256',
  })
  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
    state,
    verifier,
  }
}

/**
 * Google にリクエストを送り、応答を最後まで読む。リダイレクトはたどらず、10 秒でタイムアウトする。
 *
 * @throws OauthProviderError Google に届かないとき
 */
async function fetchGoogle(url: string, init: RequestInit) {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    return { status: response.status, body: await response.text() }
  } catch (cause) {
    throw new OauthProviderError({ cause })
  }
}

/**
 * JSON 文字列をパースする。JSON でなければ undefined を返す。結果を読むスキーマが、ほかの
 * 想定外の応答と同じように弾く。
 */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

type ReadGoogleAccountInput = {
  /** Google が発行した認可コード */
  readonly code: string
  /** PKCE の verifier（Cookie の値） */
  readonly verifier: string
  /** 認可リクエストと同じコールバック URL */
  readonly redirectUri: string
}

/**
 * 認可コードをアクセストークンに交換し、それで Google のアカウントを読む。DB にはアクセスしない。
 *
 * Google のアクセストークンはこの 1 回の読み取りにだけ使い、保存しない。応答はそれぞれ
 * スキーマで確かめる。
 *
 * @returns Google が返したままの `googleSub` / `name` / `email` / `emailVerified`
 * @throws OauthProviderError
 */
export async function readGoogleAccount(input: ReadGoogleAccountInput) {
  const tokenResponse = await fetchGoogle('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code: input.code,
      code_verifier: input.verifier,
      grant_type: 'authorization_code',
      redirect_uri: input.redirectUri,
    }),
  })
  const token = GoogleTokenSchema.safeParse(parseJson(tokenResponse.body))
  if (!token.success) {
    // 交換に失敗したときは、ログのためにステータスと本文を `cause` に残す。本文に理由
    // （`invalid_grant`、`redirect_uri_mismatch` など）が入っている。
    throw new OauthProviderError({
      cause: `POST /token: ${tokenResponse.status} ${tokenResponse.body}`,
    })
  }
  const userResponse = await fetchGoogle('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${token.data.access_token}` },
  })
  const user = GoogleUserSchema.safeParse(parseJson(userResponse.body))
  if (!user.success) {
    // 本文は個人情報を含むので、ログにはステータスだけを出す。
    throw new OauthProviderError({ cause: `GET /v1/userinfo: ${userResponse.status}` })
  }
  return {
    googleSub: user.data.sub,
    name: user.data.name,
    email: user.data.email,
    emailVerified: user.data.email_verified,
  }
}
