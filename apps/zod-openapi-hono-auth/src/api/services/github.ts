import * as z from 'zod'

import { OauthProviderError } from '@/api/errors'
import { env } from '@/data'

// GitHub のトークンエンドポイントの応答のうち、使う部分。
const GithubTokenSchema = z.object({ access_token: z.string() })

// GitHub /user の応答のうち、使う部分。ID は変わることのない数値で、文字列として持つ。
const GithubUserSchema = z.object({
  id: z.int().transform((id) => String(id)),
  login: z.string(),
  name: z.string().nullable(),
})

// GitHub /user/emails の応答。
const GithubEmailListSchema = z.array(
  z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() }),
)

type CreateGithubAuthorizationInput = {
  /** GitHub から戻ってくる URL（コールバック） */
  readonly redirectUri: string
}

/**
 * GitHub の認可ページの URL を、新しい `state` と PKCE の verifier とともに作る。
 * DB にはアクセスしない。
 *
 * `state`（256 ビットの乱数）はコールバックをこのブラウザに結び付ける。handler が Cookie に
 * 保存し、コールバックは同じ値を持ち帰らなければならない。PKCE の verifier（256 ビットの乱数）も
 * Cookie に残し、GitHub に送るのはその SHA-256 ハッシュ（`code_challenge`、S256）だけにする。
 * そのため、認可コードが盗まれても verifier が無ければ交換できない。
 *
 * @returns `url`（ブラウザの送り先）と、Cookie に保存する `state` / `verifier`
 */
export async function createGithubAuthorization(input: CreateGithubAuthorizationInput) {
  const state = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const verifier = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const query = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: input.redirectUri,
    scope: 'read:user user:email',
    state,
    code_challenge: new Uint8Array(digest).toBase64({ alphabet: 'base64url', omitPadding: true }),
    code_challenge_method: 'S256',
  })
  return {
    url: `https://github.com/login/oauth/authorize?${query.toString()}`,
    state,
    verifier,
  }
}

/**
 * GitHub にリクエストを送り、応答を最後まで読む。リダイレクトはたどらず、10 秒でタイムアウトする。
 *
 * @throws OauthProviderError GitHub に届かないとき
 */
async function fetchGithub(url: string, init: RequestInit) {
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

type ReadGithubAccountInput = {
  /** GitHub が発行した認可コード */
  readonly code: string
  /** PKCE の verifier（Cookie の値） */
  readonly verifier: string
  /** 認可リクエストと同じコールバック URL */
  readonly redirectUri: string
}

/**
 * 認可コードをアクセストークンに交換し、それで GitHub のアカウントを読む。DB にはアクセスしない。
 *
 * GitHub のアクセストークンはこの 2 回の読み取りにだけ使い、保存しない。応答はそれぞれ
 * スキーマで確かめる。交換の失敗は 200 と `{ error }` で返ってくるが、`access_token` が
 * 無いのでここで失敗する。
 *
 * @returns GitHub が返したままの `githubId` / `login` / `name` / `emails`
 * @throws OauthProviderError
 */
export async function readGithubAccount(input: ReadGithubAccountInput) {
  const tokenResponse = await fetchGithub('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
    }),
  })
  const token = GithubTokenSchema.safeParse(parseJson(tokenResponse.body))
  if (!token.success) {
    // 交換に失敗したときは、ログのためにステータスと本文を `cause` に残す。本文に理由
    // （`bad_verification_code`、`redirect_uri_mismatch` など）が入っている。
    throw new OauthProviderError({
      cause: `POST /login/oauth/access_token: ${tokenResponse.status} ${tokenResponse.body}`,
    })
  }
  const headers = {
    Authorization: `Bearer ${token.data.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'zod-openapi-hono-auth',
  }
  const userResponse = await fetchGithub('https://api.github.com/user', { headers })
  const user = GithubUserSchema.safeParse(parseJson(userResponse.body))
  if (!user.success) {
    // 本文は個人情報を含むので、ログにはステータスだけを出す。
    throw new OauthProviderError({ cause: `GET /user: ${userResponse.status}` })
  }
  const emailsResponse = await fetchGithub('https://api.github.com/user/emails', { headers })
  const emails = GithubEmailListSchema.safeParse(parseJson(emailsResponse.body))
  if (!emails.success) {
    throw new OauthProviderError({ cause: `GET /user/emails: ${emailsResponse.status}` })
  }
  return {
    githubId: user.data.id,
    login: user.data.login,
    name: user.data.name,
    emails: emails.data,
  }
}
