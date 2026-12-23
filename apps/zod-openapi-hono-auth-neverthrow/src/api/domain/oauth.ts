import * as z from 'zod'

import { readFirstStepDecision } from './totp'

// プロバイダー（GitHub・Google）でのログインを、3 つの段階で表す。どの段階も純粋関数で、選択型を
// 返す。名前の付いたいくつかの場合のうち、ちょうど 1 つである値（`type` がどの場合かを表す）で、
// その場合に存在する値だけを持つ。
//
//   コールバック（クエリと Cookie）    →   accepted / rejected         readOauthCallback
//   プロバイダーが返したアカウント     →   verified / unverified       makeGithubProfile,
//                                                                      makeGoogleProfile
//   プロフィールと登録済みのユーザー   →   logIn / askSecondFactor /   readOauthLoginDecision
//                                          register / refuse
//
// 外から来た値は、ありえない組み合わせも書ける（認可コードはあるのに `state` が無いコールバック、
// 確認済みなのにアドレスが無いアカウント）。選択型では書けない。交換する認可コードは
// `accepted` だけ、アドレスは `verified` だけ、新しいユーザーの材料は `register` だけ、
// ログインさせる `user` は `logIn` だけが持つ。usecase は、次の段階に要る値を、その段階へ進んでよい
// 場合から取り出す。`type` を見るまでは、渡す値がそこに無い。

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
 * 4 つの値は、入るときはどれも省略できるが、出るときに省略できるものは無い。`code` と `verifier` を
 * 持つのは `accepted` だけなので、答えが `accepted` だと分かるまでは、トークンに交換するものが
 * 無い。
 *
 * @param input.code - コールバックのクエリにある認可コード
 * @param input.state - コールバックのクエリにある `state`
 * @param input.expectedState - 認可リクエストで送った `state`（Cookie の値）
 * @param input.verifier - PKCE の verifier（Cookie の値）
 * @returns `accepted`（トークンに交換する `code` と `verifier` を持つ）か `rejected`
 * @example
 * readOauthCallback({ code, state, expectedState: state, verifier })
 * // => { type: 'accepted', code, verifier }
 * @example
 * // `state` が Cookie と違う、または何かが足りない
 * readOauthCallback({ code, state, expectedState: otherState, verifier })
 * // => { type: 'rejected' }
 */
export const readOauthCallback = (input: z.infer<typeof ReadOauthCallbackInput>) => {
  const { code, state, expectedState, verifier } = input
  if (
    code === undefined ||
    state === undefined ||
    expectedState === undefined ||
    verifier === undefined
  ) {
    return { type: 'rejected' } as const
  }
  if (state !== expectedState) return { type: 'rejected' } as const
  return { type: 'accepted', code, verifier } as const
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
 * プロフィールが `verified` になるのは、プライマリのアドレスを GitHub が確認済みのときだけで、
 * アドレスを持つのもそのときだけ。GitHub には未確認のアドレスを誰でも登録できるので、それを
 * 信じると、アドレスの持ち主になりすましてログインできてしまう。`unverified` のプロフィールは
 * アドレスをまったく持たないので、間違って信じることもない。アドレスは正規化済みで届く（GitHub の
 * 応答を読むところで service が行う）。この API が受け付けない形のアドレスは undefined で届き、
 * アドレス無しとして扱う。
 *
 * @param input.githubId - GitHub のユーザー ID（変わらない）
 * @param input.login - GitHub のユーザー名
 * @param input.name - 表示名。未設定なら null
 * @param input.emails - GitHub に登録されているメールアドレスの一覧（どれも正規化済み。この API が
 * 受け付けない形なら undefined）
 * @returns `verified`（`githubId`、`name`（表示名。未設定ならユーザー名）、`email` を持つ）か、
 * `unverified`（`githubId` だけを持つ）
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
 * // => { type: 'verified', githubId, name: 'octocat', email: octocatEmail }
 * @example
 * // プライマリのアドレスが未確認。確認済みの別のアドレスがあっても unverified になる
 * makeGithubProfile({
 *   githubId,
 *   login: 'octocat',
 *   name: null,
 *   emails: [
 *     { email: octocatEmail, primary: true, verified: false },
 *     { email: otherEmail, primary: false, verified: true },
 *   ],
 * })
 * // => { type: 'unverified', githubId }
 */
export const makeGithubProfile = (input: z.infer<typeof MakeGithubProfileInput>) => {
  const email = input.emails.find((item) => item.primary && item.verified)?.email
  if (email === undefined) return { type: 'unverified', githubId: input.githubId } as const
  return {
    type: 'verified',
    githubId: input.githubId,
    name: input.name ?? input.login,
    email,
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
 * プロフィールが `verified` になるのは、Google がアドレスを確認済みとしていて（`email_verified`）、
 * かつアドレスがあるときだけ。理由は GitHub と同じ。Google はこの 2 つを別々の項目で送るので、
 * 「確認済みなのにアドレスが無い」という応答もありうる。ここではそれを `unverified` にする。
 * アドレスは、GitHub と同じく正規化済みで届く。
 *
 * @param input.googleSub - Google のアカウント ID（`sub`。変わらない）
 * @param input.name - 表示名。未設定なら undefined
 * @param input.email - 正規化済みのメールアドレス。未設定、またはこの API が受け付けない形なら
 * undefined
 * @param input.emailVerified - Google がアドレスを確認済みかどうか
 * @returns `verified`（`googleSub`、`name`（未設定なら `Google ユーザー`）、`email` を持つ）か、
 * `unverified`（`googleSub` だけを持つ）
 * @example
 * makeGoogleProfile({ googleSub, name, email, emailVerified: true })
 * // => { type: 'verified', googleSub, name, email }
 * @example
 * makeGoogleProfile({ googleSub, name, email, emailVerified: false })
 * // => { type: 'unverified', googleSub }
 */
export const makeGoogleProfile = (input: z.infer<typeof MakeGoogleProfileInput>) => {
  if (input.emailVerified !== true || input.email === undefined) {
    return { type: 'unverified', googleSub: input.googleSub } as const
  }
  return {
    type: 'verified',
    googleSub: input.googleSub,
    name: input.name ?? 'Google ユーザー',
    email: input.email,
  } as const
}

const ReadOauthLoginDecisionInput = z
  .object({
    profile: z
      .discriminatedUnion('type', [
        z
          .object({
            type: z.literal('verified').meta({
              description: 'もう一方の状態と見分けるための値',
              example: 'verified',
            }),
            name: z.string().meta({ description: '表示名', example: 'Octo Cat' }),
            email: z.string().brand<'Email'>().meta({
              description: 'プロバイダーが確認済みのメールアドレス',
              example: 'octocat@github.com',
            }),
          })
          .readonly()
          .meta({ description: 'アカウントのアドレスを、プロバイダーが確認済み' }),
        z
          .object({
            type: z.literal('unverified').meta({
              description: 'もう一方の状態と見分けるための値',
              example: 'unverified',
            }),
          })
          .readonly()
          .meta({ description: 'アカウントに、プロバイダーが確認済みのアドレスが無い' }),
      ])
      .meta({
        description:
          'アカウントのプロフィール。2 つの状態のどちらか（`makeGithubProfile` と `makeGoogleProfile` が返すもの）',
      }),
    registered: z
      .object({
        id: z.string().meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
        name: z.string().meta({ description: '表示名', example: 'Octo Cat' }),
        email: z.string().meta({ description: 'メールアドレス', example: 'octocat@github.com' }),
        totpEnabled: z.boolean().meta({ description: '2 段階認証が有効かどうか', example: false }),
      })
      .readonly()
      .optional()
      .meta({
        description:
          'このアカウントの ID で登録済みのユーザー。いなければ undefined（初回のログイン）',
      }),
  })
  .readonly()
  .meta({ description: 'プロバイダーでのログインをどう扱うかを判断するための入力' })

/**
 * プロバイダーでのログインをどう扱うかを判断する。ログインさせる、2 段階目を求める、登録する、
 * 拒否するのどれか。
 *
 * | アカウント       | 2 段階認証           | プロフィール | 判断              |
 * | ---------------- | -------------------- | ------------ | ----------------- |
 * | ユーザーがいる   | 無効                 | どちらでも   | `logIn`           |
 * | ユーザーがいる   | 有効                 | どちらでも   | `askSecondFactor` |
 * | ユーザーがいない | （ユーザーがいない） | `verified`   | `register`        |
 * | ユーザーがいない | （ユーザーがいない） | `unverified` | `refuse`          |
 *
 * 登録済みのユーザーは、プロフィールが何であっても先へ進む。ユーザーはアカウントの ID で
 * 探していて、プロバイダー側のアドレスはその後に変わっているかもしれないため。初回のログインには、
 * 登録に使う確認済みのアドレスが要る。`name` と `email` を持つのは `register` だけなので、
 * プロバイダーがアドレスを確認していない限り、この判断からユーザーを登録する材料は出てこない。
 *
 * プロバイダーは 1 段階目で、2 段階目ではない。2 段階認証を有効にしたユーザーには、GitHub や
 * Google の後にもコードを求める。登録済みのユーザーへの答えは、どのログインにも共通の判断
 * （`readFirstStepDecision`）。`user` を持つのは `logIn` だけで、`askSecondFactor` はユーザーの
 * うち `userId` しか持たない。`register` ではまだ誰もログインしていない。登録した後は、その
 * ユーザーについても `readFirstStepDecision` が判断する。
 *
 * @param input.profile - アカウントのプロフィール（`verified` なら `name` と `email` を持つ。または
 * `unverified`）
 * @param input.registered - このアカウントの ID で登録済みのユーザー。いなければ undefined
 * @returns `logIn`（`user`（`id` / `name` / `email` / `totpEnabled: false`）を持つ）、
 * `askSecondFactor`（`userId` を持つ）、`register`（新しいユーザーの `name` と `email` を
 * 持つ）、`refuse` のどれか
 * @example
 * readOauthLoginDecision({
 *   profile: { type: 'unverified' },
 *   registered: { id, name, email, totpEnabled: false },
 * })
 * // => { type: 'logIn', user: { id, name, email, totpEnabled: false } }
 * @example
 * readOauthLoginDecision({
 *   profile: { type: 'unverified' },
 *   registered: { id, name, email, totpEnabled: true },
 * })
 * // => { type: 'askSecondFactor', userId: id }
 * @example
 * readOauthLoginDecision({ profile: { type: 'verified', name, email }, registered: undefined })
 * // => { type: 'register', name, email }
 * @example
 * readOauthLoginDecision({ profile: { type: 'unverified' }, registered: undefined })
 * // => { type: 'refuse' }
 */
export const readOauthLoginDecision = (input: z.infer<typeof ReadOauthLoginDecisionInput>) => {
  const { profile, registered } = input
  if (registered !== undefined) return readFirstStepDecision({ user: registered })
  if (profile.type === 'unverified') return { type: 'refuse' } as const
  return { type: 'register', name: profile.name, email: profile.email } as const
}
