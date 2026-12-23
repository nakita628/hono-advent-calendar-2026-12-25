import { sha256 } from 'hono/utils/crypto'
import { ok, Result, ResultAsync, safeTry } from 'neverthrow'
import * as z from 'zod'

import { oauthProviderError } from '@/api/errors'
import { env } from '@/data'

// 認可 URL を作るときに、呼び出し側が対処できる失敗は無いので、ただの Promise を返す。GitHub との
// 通信は失敗しうる。`fetch` は reject し、`JSON.parse` は投げる。どちらも
// `ResultAsync.fromThrowable` と `Result.fromThrowable` で値として受けるので、アカウントの
// 読み取りは `ResultAsync` を返し、投げることはない。

const CreateGithubAuthorizationInput = z
  .object({
    redirectUri: z.string().meta({
      description: 'GitHub から戻ってくる URL（コールバック）',
      example: 'http://localhost:8787/api/oauth/github/callback',
    }),
  })
  .readonly()
  .meta({ description: 'GitHub の認可 URL を作るための入力' })

/**
 * GitHub の認可ページの URL を、新しい `state` と PKCE の verifier とともに作る。DB には
 * アクセスしない。
 *
 * `state`（256 ビットの乱数）はコールバックをこのブラウザに結び付ける。handler が Cookie に保存し、
 * コールバックは同じ値を持ち帰らなければならない。PKCE の verifier（256 ビットの乱数）も Cookie に
 * 残し、GitHub に送るのはその SHA-256 ハッシュ（`code_challenge`、S256）だけにする。そのため、
 * 認可コードが盗まれても verifier が無ければ交換できない。
 *
 * ハッシュは hono/utils/crypto の `sha256`。Hono には乱数のヘルパーが無いので、2 つの乱数は
 * Web Crypto API（`crypto.getRandomValues`）で作る。
 *
 * ```mermaid
 * flowchart LR
 *   R[乱数 32 バイト] --> ST[state]
 *   R2[乱数 32 バイト] --> V[verifier] --> H["sha256（hono/utils/crypto）、base64url"] --> CH[code_challenge]
 *   ST --> U["https://github.com/login/oauth/authorize<br/>client_id, redirect_uri, scope, state, code_challenge, S256"]
 *   CH --> U
 * ```
 *
 * @param input.redirectUri - GitHub から戻ってくる URL（コールバック）
 * @returns `url`（ブラウザの送り先）、`state` と `verifier`（Cookie に保持する）
 */
export const createGithubAuthorization = async (
  input: z.infer<typeof CreateGithubAuthorizationInput>,
) => {
  const state = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const verifier = crypto.getRandomValues(new Uint8Array(32)).toHex()
  // ハッシュは 16 進で返る。`sha256` が null を返すのは Web Crypto API が無い環境だけで、
  // Workers では起こらない。起きたら、リクエストの失敗ではなくランタイムの欠陥なので、値では
  // 返さずに投げる（panic）。
  const digest = await sha256(verifier)
  if (digest === null) {
    throw new Error('この環境では SHA-256 を使えません')
  }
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
  } as const
}

const ReadGithubAccountInput = z
  .object({
    code: z.string().brand<'AuthorizationCode'>().meta({
      description: 'GitHub が発行した認可コード',
      example: 'a1b2c3d4e5',
    }),
    verifier: z.string().brand<'PkceVerifier'>().meta({
      description: 'PKCE の verifier（Cookie の値）',
      example: '2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a',
    }),
    redirectUri: z.string().meta({
      description: '認可リクエストと同じコールバックの URL',
      example: 'http://localhost:8787/api/oauth/github/callback',
    }),
  })
  .readonly()
  .meta({ description: '認可コードから GitHub のアカウントを読むための入力' })

const GithubTokenSchema = z
  .object({
    access_token: z
      .string()
      .meta({ description: 'アクセストークン', example: 'gho_16C7e42F292c69' }),
  })
  .readonly()
  .meta({ description: 'GitHub のトークンエンドポイントの応答のうち、使う部分' })

const GithubUserSchema = z
  .object({
    id: z
      .int()
      .transform((id) => String(id))
      .pipe(z.string().brand<'GithubId'>())
      .meta({ description: 'GitHub のユーザー ID（変わらない）。文字列で持つ', example: 583231 }),
    login: z.string().meta({ description: 'ユーザー名', example: 'octocat' }),
    name: z
      .string()
      .nullable()
      .meta({ description: '表示名。未設定なら null', example: 'Octo Cat' }),
  })
  .readonly()
  .meta({ description: 'GitHub の /user の応答のうち、使う部分' })

const GithubEmailListSchema = z
  .array(
    z
      .object({
        // 契約（main.tsp）の `Email` と同じように正規化するので、登録したときのアドレスとそのまま
        // 比べられる。この API が受け付けない形のアドレスは undefined にする。ログインには
        // 使えないが、一覧全体を失敗させることもない。
        email: z
          .string()
          .trim()
          .toLowerCase()
          .pipe(z.email().max(254))
          .brand<'Email'>()
          .optional()
          .catch(undefined)
          .meta({
            description:
              'メールアドレス。前後の空白を除き、小文字にしたもの。この API が受け付けない形なら undefined',
            example: 'octocat@github.com',
          }),
        primary: z.boolean().meta({ description: 'プライマリのアドレスかどうか', example: true }),
        verified: z.boolean().meta({ description: 'GitHub が確認済みかどうか', example: true }),
      })
      .readonly(),
  )
  .readonly()
  .meta({ description: 'GitHub の /user/emails の応答' })

/**
 * 認可コードをアクセストークンに交換し、それで GitHub のアカウントを読む。DB にはアクセスしない。
 *
 * GitHub のアクセストークンはこの 2 回の読み取りにだけ使い、保存しない。応答はそれぞれスキーマで
 * 確かめる。交換の失敗は 200 と `{ error }` で返ってくるが、`access_token` が無いのでここで
 * 失敗する。値を最終的な形にするのも同じスキーマで、メールアドレスは正規化（前後の空白を除き、
 * 小文字にする）され、`Email` のブランドが付く。リダイレクトはたどらず、どのリクエストも 10 秒で
 * タイムアウトする。
 *
 * ```mermaid
 * flowchart TD
 *   C["code, verifier, redirectUri"] --> T["POST github.com/login/oauth/access_token<br/>client_id, client_secret, code, code_verifier"]
 *   T -- access_token が無い --> E[OauthProviderError]
 *   T -- access_token --> U["GET api.github.com/user"]
 *   U -- 想定外の応答 --> E
 *   U -- "id, login, name" --> M["GET api.github.com/user/emails"]
 *   M -- 想定外の応答 --> E
 *   M -- emails --> R["githubId, login, name, emails"]
 * ```
 *
 * @param input.code - GitHub が発行した認可コード
 * @param input.verifier - PKCE の verifier（Cookie の値）
 * @param input.redirectUri - 認可リクエストと同じコールバックの URL
 * @returns `githubId`（`GithubId` のブランド付き）、`login`、`name`、`emails`（どれも正規化済みで
 * `Email` のブランド付き。この API が受け付けない形なら undefined）。失敗すると
 * OauthProviderError
 */
export const readGithubAccount = (input: z.infer<typeof ReadGithubAccountInput>) =>
  safeTry(async function* () {
    const tokenResponse = yield* ResultAsync.fromThrowable(
      async () => {
        const response = await fetch('https://github.com/login/oauth/access_token', {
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
        return { status: response.status, body: await response.text() } as const
      },
      (cause) => oauthProviderError({ cause }),
    )()
    // 交換に失敗したときは、ログのためにステータスと本文を `cause` に残す。本文に理由
    // （`bad_verification_code`、`redirect_uri_mismatch` など）が入っている。
    const token = yield* Result.fromThrowable(
      () => GithubTokenSchema.parse(JSON.parse(tokenResponse.body)),
      () =>
        oauthProviderError({
          cause: `POST /login/oauth/access_token: ${tokenResponse.status} ${tokenResponse.body}`,
        }),
    )()
    const headers = {
      Authorization: `Bearer ${token.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'zod-openapi-hono-auth-neverthrow',
    } as const
    const userResponse = yield* ResultAsync.fromThrowable(
      async () => {
        const response = await fetch('https://api.github.com/user', {
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        })
        return { status: response.status, body: await response.text() } as const
      },
      (cause) => oauthProviderError({ cause }),
    )()
    const user = yield* Result.fromThrowable(
      () => GithubUserSchema.parse(JSON.parse(userResponse.body)),
      // 本文は個人情報を含むので、ログにはステータスだけを出す。
      () => oauthProviderError({ cause: `GET /user: ${userResponse.status}` }),
    )()
    const emailsResponse = yield* ResultAsync.fromThrowable(
      async () => {
        const response = await fetch('https://api.github.com/user/emails', {
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        })
        return { status: response.status, body: await response.text() } as const
      },
      (cause) => oauthProviderError({ cause }),
    )()
    const emails = yield* Result.fromThrowable(
      () => GithubEmailListSchema.parse(JSON.parse(emailsResponse.body)),
      () => oauthProviderError({ cause: `GET /user/emails: ${emailsResponse.status}` }),
    )()
    return ok({ githubId: user.id, login: user.login, name: user.name, emails } as const)
  })
