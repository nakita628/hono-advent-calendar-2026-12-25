import { sha256 } from 'hono/utils/crypto'
import { ok, Result, ResultAsync, safeTry } from 'neverthrow'
import * as z from 'zod'

import { oauthProviderError } from '@/api/errors'
import { env } from '@/data'

// 認可 URL を作るときに、呼び出し側が対処できる失敗は無いので、ただの Promise を返す。Google との
// 通信は失敗しうる。`fetch` は reject し、`JSON.parse` は投げる。どちらも
// `ResultAsync.fromThrowable` と `Result.fromThrowable` で値として受けるので、アカウントの
// 読み取りは `ResultAsync` を返し、投げることはない。

const CreateGoogleAuthorizationInput = z
  .object({
    redirectUri: z.string().meta({
      description: 'Google から戻ってくる URL（コールバック）',
      example: 'http://localhost:8787/api/oauth/google/callback',
    }),
  })
  .readonly()
  .meta({ description: 'Google の認可 URL を作るための入力' })

/**
 * Google の認可ページの URL を、新しい `state` と PKCE の verifier とともに作る。DB には
 * アクセスしない。
 *
 * `state`（256 ビットの乱数）はコールバックをこのブラウザに結び付ける。handler が Cookie に保存し、
 * コールバックは同じ値を持ち帰らなければならない。PKCE の verifier（256 ビットの乱数）も Cookie に
 * 残し、Google に送るのはその SHA-256 ハッシュ（`code_challenge`、S256）だけにする。そのため、
 * 認可コードが盗まれても verifier が無ければ交換できない。
 *
 * ハッシュは hono/utils/crypto の `sha256`。Hono には乱数のヘルパーが無いので、2 つの乱数は
 * Web Crypto API（`crypto.getRandomValues`）で作る。
 *
 * ```mermaid
 * flowchart LR
 *   R[乱数 32 バイト] --> ST[state]
 *   R2[乱数 32 バイト] --> V[verifier] --> H["sha256（hono/utils/crypto）、base64url"] --> CH[code_challenge]
 *   ST --> U["https://accounts.google.com/o/oauth2/v2/auth<br/>client_id, redirect_uri, response_type=code, scope, state, code_challenge, S256"]
 *   CH --> U
 * ```
 *
 * @param input.redirectUri - Google から戻ってくる URL（コールバック）
 * @returns `url`（ブラウザの送り先）、`state` と `verifier`（Cookie に保持する）
 */
export const createGoogleAuthorization = async (
  input: z.infer<typeof CreateGoogleAuthorizationInput>,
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
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: Uint8Array.fromHex(digest).toBase64({
      alphabet: 'base64url',
      omitPadding: true,
    }),
    code_challenge_method: 'S256',
  })
  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
    state,
    verifier,
  } as const
}

const ReadGoogleAccountInput = z
  .object({
    code: z.string().brand<'AuthorizationCode'>().meta({
      description: 'Google が発行した認可コード',
      example: '4/0AX4XfWh',
    }),
    verifier: z.string().brand<'PkceVerifier'>().meta({
      description: 'PKCE の verifier（Cookie の値）',
      example: '2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a',
    }),
    redirectUri: z.string().meta({
      description: '認可リクエストと同じコールバックの URL',
      example: 'http://localhost:8787/api/oauth/google/callback',
    }),
  })
  .readonly()
  .meta({ description: '認可コードから Google のアカウントを読むための入力' })

const GoogleTokenSchema = z
  .object({
    access_token: z.string().meta({ description: 'アクセストークン', example: 'ya29.a0AfH6SMB' }),
  })
  .readonly()
  .meta({ description: 'Google のトークンエンドポイントの応答のうち、使う部分' })

const GoogleUserSchema = z
  .object({
    sub: z.string().brand<'GoogleSub'>().meta({
      description: 'Google のアカウント ID（変わらない）',
      example: '110169484474386276334',
    }),
    name: z.string().optional().meta({ description: '表示名', example: 'Taro Yamada' }),
    // 契約（main.tsp）の `Email` と同じように正規化するので、登録したときのアドレスとそのまま
    // 比べられる。この API が受け付けない形のアドレスは undefined にする。使えるアドレスが無い
    // アカウントになり、usecase が拒否する。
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
          'メールアドレス。前後の空白を除き、小文字にしたもの。未設定、またはこの API が受け付けない形なら undefined',
        example: 'taro@example.com',
      }),
    email_verified: z
      .boolean()
      .optional()
      .meta({ description: 'Google が確認済みかどうか', example: true }),
  })
  .readonly()
  .meta({ description: 'Google の userinfo の応答のうち、使う部分' })

/**
 * 認可コードをアクセストークンに交換し、それで Google のアカウントを読む。DB にはアクセスしない。
 *
 * Google のアクセストークンはこの 1 回の読み取りにだけ使い、保存しない。応答はそれぞれスキーマで
 * 確かめる。値を最終的な形にするのも同じスキーマで、メールアドレスは正規化（前後の空白を除き、
 * 小文字にする）され、`Email` のブランドが付く。リダイレクトはたどらず、どのリクエストも 10 秒で
 * タイムアウトする。
 *
 * ```mermaid
 * flowchart TD
 *   C["code, verifier, redirectUri"] --> T["POST oauth2.googleapis.com/token<br/>client_id, client_secret, code, code_verifier, grant_type"]
 *   T -- access_token が無い --> E[OauthProviderError]
 *   T -- access_token --> U["GET openidconnect.googleapis.com/v1/userinfo"]
 *   U -- 想定外の応答 --> E
 *   U -- "sub, name, email, email_verified" --> R["googleSub, name, email, emailVerified"]
 * ```
 *
 * @param input.code - Google が発行した認可コード
 * @param input.verifier - PKCE の verifier（Cookie の値）
 * @param input.redirectUri - 認可リクエストと同じコールバックの URL
 * @returns `googleSub`（`GoogleSub` のブランド付き）、`name`、`email`（正規化済みで `Email` の
 * ブランド付き。無ければ undefined）、`emailVerified`。失敗すると OauthProviderError
 */
export const readGoogleAccount = (input: z.infer<typeof ReadGoogleAccountInput>) =>
  safeTry(async function* () {
    const tokenResponse = yield* ResultAsync.fromThrowable(
      async () => {
        const response = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          body: new URLSearchParams({
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            code: input.code,
            code_verifier: input.verifier,
            grant_type: 'authorization_code',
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
    // （`invalid_grant`、`redirect_uri_mismatch` など）が入っている。
    const token = yield* Result.fromThrowable(
      () => GoogleTokenSchema.parse(JSON.parse(tokenResponse.body)),
      () =>
        oauthProviderError({
          cause: `POST /token: ${tokenResponse.status} ${tokenResponse.body}`,
        }),
    )()
    const userResponse = yield* ResultAsync.fromThrowable(
      async () => {
        const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${token.access_token}` },
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        })
        return { status: response.status, body: await response.text() } as const
      },
      (cause) => oauthProviderError({ cause }),
    )()
    const user = yield* Result.fromThrowable(
      () => GoogleUserSchema.parse(JSON.parse(userResponse.body)),
      // 本文は個人情報を含むので、ログにはステータスだけを出す。
      () => oauthProviderError({ cause: `GET /v1/userinfo: ${userResponse.status}` }),
    )()
    return ok({
      googleSub: user.sub,
      name: user.name,
      email: user.email,
      emailVerified: user.email_verified,
    } as const)
  })
