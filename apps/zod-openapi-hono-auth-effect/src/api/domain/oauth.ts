import * as z from 'zod'

const ReadOauthCallbackInput = z
  .object({
    code: z.string().brand<'AuthorizationCode'>().optional().meta({
      description: 'コールバックのクエリにある認可コード',
      example: 'a1b2c3d4e5',
    }),
    state: z.string().brand<'OauthState'>().optional().meta({
      description: 'コールバックのクエリにある `state`',
      example: '6a1f3c0e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a',
    }),
    expectedState: z.string().brand<'OauthState'>().optional().meta({
      description: '認可リクエストで送った `state`（Cookie の値）',
      example: '6a1f3c0e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a',
    }),
    verifier: z.string().brand<'PkceVerifier'>().optional().meta({
      description: 'PKCE の verifier（Cookie の値）',
      example: '2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a',
    }),
  })
  .readonly()
  .meta({ description: '認可リクエストのコールバックを照合するための入力' })

/**
 * コールバックが、このブラウザの始めた認可リクエストのものかを確かめる。
 *
 * クエリの `state` は、Cookie に保持した `state` と一致しなければならない。攻撃者が自分の
 * 認可コードを付けたコールバックに被害者を送り込んでも（ログイン CSRF）、その Cookie は
 * 設定できないので一致しない。認可コードの無いコールバック（ユーザーが拒否した、または
 * プロバイダーがエラーを返した）と、Cookie の期限が切れたコールバックも同じように拒否する。
 *
 * @param input.code - コールバックのクエリにある認可コード
 * @param input.state - コールバックのクエリにある `state`
 * @param input.expectedState - 認可リクエストで送った `state`（Cookie の値）
 * @param input.verifier - PKCE の verifier（Cookie の値）
 * @returns トークンと交換する `code` と `verifier`。拒否すべきコールバックなら undefined
 * @example
 * readOauthCallback({ code, state, expectedState: state, verifier })
 * // => { code, verifier }
 * @example
 * // `state` が Cookie と違う、または何かが足りない
 * readOauthCallback({ code, state, expectedState: otherState, verifier })
 * // => undefined
 */
export const readOauthCallback = (input: z.infer<typeof ReadOauthCallbackInput>) => {
  const { code, state, expectedState, verifier } = input
  if (
    code === undefined ||
    state === undefined ||
    expectedState === undefined ||
    verifier === undefined
  ) {
    return undefined
  }
  if (state !== expectedState) return undefined
  return { code, verifier } as const
}

const MakeGithubProfileInput = z
  .object({
    githubId: z
      .string()
      .brand<'GithubId'>()
      .meta({ description: 'GitHub のユーザー ID（変わらない）', example: '583231' }),
    login: z.string().meta({ description: 'GitHub のユーザー名', example: 'octocat' }),
    name: z
      .string()
      .nullable()
      .meta({ description: '表示名。未設定なら null', example: 'Octo Cat' }),
    emails: z
      .array(
        z
          .object({
            email: z.string().brand<'Email'>().optional().meta({
              description: 'メールアドレス（正規化済み）。この API が受け付けない形なら undefined',
              example: 'octocat@github.com',
            }),
            primary: z
              .boolean()
              .meta({ description: 'プライマリのアドレスかどうか', example: true }),
            verified: z.boolean().meta({ description: 'GitHub が確認済みかどうか', example: true }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'GitHub に登録されているメールアドレス' }),
  })
  .readonly()
  .meta({ description: 'GitHub のアカウントのプロフィールを作るための入力' })

/**
 * service が読んだ GitHub のアカウントから、この API で使うプロフィールを作る。
 *
 * メールアドレスはプライマリのものを、GitHub が確認済みのときだけ使う。未確認のアドレスは誰でも
 * GitHub に登録できるので、信用するとそのアドレスの持ち主としてログインできてしまう。アドレスは
 * 正規化済みで届く（service が GitHub の応答を読むところで行う）。この API が受け付けない形の
 * アドレスは undefined で届き、アドレス無しとして扱う。
 *
 * @param input.githubId - GitHub のユーザー ID（変わらない）
 * @param input.login - GitHub のユーザー名
 * @param input.name - 表示名。未設定なら null
 * @param input.emails - GitHub に登録されているメールアドレスの一覧（どれも正規化済み。この API が
 * 受け付けない形なら undefined）
 * @returns `githubId`、`name`（表示名。未設定ならユーザー名）、`email`（確認済みのプライマリの
 * アドレスが無ければ undefined）
 * @example
 * makeGithubProfile({
 *   githubId,
 *   login: 'octocat',
 *   name: null,
 *   emails: [
 *     { email: octocatEmail, primary: true, verified: true },
 *     { email: otherEmail, primary: false, verified: true },
 *   ],
 * })
 * // => { githubId, name: 'octocat', email: octocatEmail }
 * @example
 * // プライマリのアドレスが未確認。確認済みの別のアドレスがあっても、アドレス無しになる
 * makeGithubProfile({
 *   githubId,
 *   login: 'octocat',
 *   name: null,
 *   emails: [
 *     { email: octocatEmail, primary: true, verified: false },
 *     { email: otherEmail, primary: false, verified: true },
 *   ],
 * })
 * // => { githubId, name: 'octocat', email: undefined }
 */
export const makeGithubProfile = (input: z.infer<typeof MakeGithubProfileInput>) => {
  return {
    githubId: input.githubId,
    name: input.name ?? input.login,
    email: input.emails.find((item) => item.primary && item.verified)?.email,
  } as const
}

const MakeGoogleProfileInput = z
  .object({
    googleSub: z.string().brand<'GoogleSub'>().meta({
      description: 'Google のアカウント ID（`sub`。変わらない）',
      example: '110169484474386276334',
    }),
    name: z
      .string()
      .optional()
      .meta({ description: '表示名。未設定なら undefined', example: 'Taro Yamada' }),
    email: z.string().brand<'Email'>().optional().meta({
      description:
        '正規化済みのメールアドレス。未設定、またはこの API が受け付けない形なら undefined',
      example: 'taro@example.com',
    }),
    emailVerified: z
      .boolean()
      .optional()
      .meta({ description: 'Google がアドレスを確認済みかどうか', example: true }),
  })
  .readonly()
  .meta({ description: 'Google のアカウントのプロフィールを作るための入力' })

/**
 * service が読んだ Google のアカウントから、この API で使うプロフィールを作る。
 *
 * メールアドレスは、Google が確認済み（`email_verified`）としたときだけ使う。理由は GitHub と同じ。
 * アドレスは GitHub と同じく正規化済みで届く。
 *
 * @param input.googleSub - Google のアカウント ID（`sub`。変わらない）
 * @param input.name - 表示名。未設定なら undefined
 * @param input.email - 正規化済みのメールアドレス。未設定、またはこの API が受け付けない形なら
 * undefined
 * @param input.emailVerified - Google がアドレスを確認済みかどうか
 * @returns `googleSub`、`name`（未設定なら `Google ユーザー`）、`email`（未確認なら undefined）
 * @example
 * makeGoogleProfile({ googleSub, name, email, emailVerified: true })
 * // => { googleSub, name, email }
 * @example
 * makeGoogleProfile({ googleSub, name: undefined, email, emailVerified: false })
 * // => { googleSub, name: 'Google ユーザー', email: undefined }
 */
export const makeGoogleProfile = (input: z.infer<typeof MakeGoogleProfileInput>) => {
  return {
    googleSub: input.googleSub,
    name: input.name ?? 'Google ユーザー',
    email: input.emailVerified === true ? input.email : undefined,
  } as const
}
