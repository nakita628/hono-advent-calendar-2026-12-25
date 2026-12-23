import * as z from 'zod'

// 契約（main.tsp）の `email` と同じ正規化と上限。前後の空白を除き、小文字にする。254 文字まで。
const EmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254))

type ReadOauthCallbackInput = {
  /** コールバックのクエリにある認可コード */
  readonly code: string | undefined
  /** コールバックのクエリにある `state` */
  readonly state: string | undefined
  /** 認可リクエストで送った `state`（Cookie の値） */
  readonly expectedState: string | undefined
  /** PKCE の verifier（Cookie の値） */
  readonly verifier: string | undefined
}

/**
 * コールバックが、このブラウザの始めた認可リクエストのものかを確かめる。
 *
 * クエリの `state` は、Cookie に保持した `state` と一致しなければならない。攻撃者が自分の
 * 認可コードを付けたコールバックに被害者を送り込んでも（ログイン CSRF）、その Cookie は
 * 設定できないので一致しない。認可コードの無いコールバック（ユーザーが拒否した、または
 * プロバイダーがエラーを返した）と、Cookie の期限が切れたコールバックも同じように拒否する。
 *
 * @returns トークンと交換する `code` と `verifier`。拒否すべきコールバックなら undefined
 */
export function readOauthCallback(input: ReadOauthCallbackInput) {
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
  return { code, verifier }
}

type MakeGithubProfileInput = {
  /** GitHub のユーザー ID（変わらない） */
  readonly githubId: string
  /** GitHub のユーザー名 */
  readonly login: string
  /** 表示名。未設定なら null */
  readonly name: string | null
  /** GitHub に登録されているメールアドレスの一覧 */
  readonly emails: readonly {
    readonly email: string
    readonly primary: boolean
    readonly verified: boolean
  }[]
}

/**
 * GitHub が返した内容から、この API で使うプロフィールを作る。
 *
 * メールアドレスはプライマリのものを、GitHub が確認済みのときだけ使う。未確認のアドレスは
 * 誰でも GitHub に登録できるので、信用するとそのアドレスの持ち主としてログインできてしまう。
 * この API が受け付けない形式や長さのアドレスは、アドレス無しとして扱う。
 *
 * @returns `githubId`、`name`（表示名。未設定ならユーザー名）、`email`（確認済みの
 *   プライマリのアドレスが無ければ undefined）
 */
export function makeGithubProfile(input: MakeGithubProfileInput) {
  return {
    githubId: input.githubId,
    name: input.name ?? input.login,
    email: EmailSchema.safeParse(input.emails.find((item) => item.primary && item.verified)?.email)
      .data,
  }
}

type MakeGoogleProfileInput = {
  /** Google のアカウント ID（`sub`。変わらない） */
  readonly googleSub: string
  /** 表示名。未設定なら undefined */
  readonly name: string | undefined
  /** メールアドレス */
  readonly email: string | undefined
  /** Google がアドレスを確認済みかどうか */
  readonly emailVerified: boolean | undefined
}

/**
 * Google が返した内容から、この API で使うプロフィールを作る。
 *
 * メールアドレスは、Google が確認済み（`email_verified`）としたときだけ使う。理由は GitHub と
 * 同じで、正規化も同じように行う。
 *
 * @returns `googleSub`、`name`（未設定なら `Google ユーザー`）、`email`（未確認なら undefined）
 */
export function makeGoogleProfile(input: MakeGoogleProfileInput) {
  return {
    googleSub: input.googleSub,
    name: input.name ?? 'Google ユーザー',
    email: input.emailVerified === true ? EmailSchema.safeParse(input.email).data : undefined,
  }
}
