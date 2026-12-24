import { sha256 } from 'hono/utils/crypto'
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
  // `sha256` は 16 進で返す。null を返すのは Web Crypto API が無い環境だけで、Workers では
  // 起こらない。
  const digest = z.string().parse(await sha256(verifier))
  const query = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: input.redirectUri,
    scope: 'read:user user:email',
    state,
    code_challenge: Uint8Array.fromHex(digest).toBase64({
      alphabet: 'base64url',
      omitPadding: true,
    }),
    code_challenge_method: 'S256',
  })
  return {
    url: `https://github.com/login/oauth/authorize?${query.toString()}`,
    state,
    verifier,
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
 * 無いのでここで失敗する。リダイレクトはたどらず、どのリクエストも 10 秒でタイムアウトする。
 *
 * @returns GitHub が返したままの `githubId` / `login` / `name` / `emails`
 * @throws OauthProviderError
 */
export async function readGithubAccount(input: ReadGithubAccountInput) {
  try {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code: input.code,
        code_verifier: input.verifier,
        redirect_uri: input.redirectUri,
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    const tokenBody = await tokenResponse.text()
    const token = GithubTokenSchema.safeParse(tokenResponse.ok ? JSON.parse(tokenBody) : undefined)
    if (!token.success) {
      // 交換に失敗したときは、ログのためにステータスと本文を `cause` に残す。本文に理由
      // （`bad_verification_code`、`redirect_uri_mismatch` など）が入っている。
      throw new OauthProviderError({
        cause: `POST /login/oauth/access_token: ${tokenResponse.status} ${tokenBody}`,
      })
    }
    const headers = {
      Authorization: `Bearer ${token.data.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'zod-openapi-hono-auth',
    }
    const userResponse = await fetch('https://api.github.com/user', {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    const user = GithubUserSchema.safeParse(userResponse.ok ? await userResponse.json() : undefined)
    if (!user.success) {
      // 本文は個人情報を含むので、ログにはステータスだけを出す。
      throw new OauthProviderError({ cause: `GET /user: ${userResponse.status}` })
    }
    const emailsResponse = await fetch('https://api.github.com/user/emails', {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    const emails = GithubEmailListSchema.safeParse(
      emailsResponse.ok ? await emailsResponse.json() : undefined,
    )
    if (!emails.success) {
      throw new OauthProviderError({ cause: `GET /user/emails: ${emailsResponse.status}` })
    }
    return {
      githubId: user.data.id,
      login: user.data.login,
      name: user.data.name,
      emails: emails.data,
    }
  } catch (cause) {
    if (cause instanceof OauthProviderError) throw cause
    // GitHub に届かない、10 秒で終わらない、または 200 なのに JSON ではない。
    throw new OauthProviderError({ cause })
  }
}
