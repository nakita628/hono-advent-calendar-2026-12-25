import { err, ok, safeTry } from 'neverthrow'
import * as z from 'zod'

import { REFRESH_TOKEN_FAMILY_MAX_AGE, REFRESH_TOKEN_MAX_AGE } from '@/api/constants'
import * as OauthDomain from '@/api/domain'
import * as RefreshTokenDomain from '@/api/domain'
import * as TotpDomain from '@/api/domain'
import { emailAlreadyRegistered, emailNotVerified, oauthCallbackRejected } from '@/api/errors'
import * as GithubService from '@/api/services'
import * as GoogleService from '@/api/services'
import * as JwtService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'

// `yield*` は `Result` の中身を取り出し、エラーならそこで usecase を終えて返す。失敗を見て次の手を
// 決めるところでは、代わりに `ResultAsync` を await し、`Result` を調べる。
//
// プロバイダーでのログインの判断は domain（`OauthDomain`）が行い、選択型で答える。usecase は答えの
// `type` を見て、次の段階に要るものを、そこへ進んでよい場合から取り出す。交換する認可コードは
// `accepted`、新しいユーザーの名前とアドレスは `register`、ログインさせるユーザーは `logIn` から。
//
// プロバイダーはログインの 1 段階目で、2 段階目ではない。2 段階認証を有効にしたユーザーについての
// 判断は `askSecondFactor` で、usecase は、ログインのトークンを持つ `session` ではなく、2 段階目の
// トークンを持つ `secondFactor` で答える。登録したばかりのユーザーも同じ判断
// （`readFirstStepDecision`）を通る。domain が `logIn` と答えていないユーザーを、ログインさせる
// ことはない。

const CreateGithubAuthorizationInput = z
  .object({
    redirectUri: z.string().meta({
      description: 'GitHub から戻ってくる URL（コールバック）',
      example: 'http://localhost:8787/api/oauth/github/callback',
    }),
  })
  .readonly()
  .meta({ description: 'GitHub ログインを始めるための入力' })

/**
 * GitHub ログインを始める。新しい `state` と PKCE の verifier を作り、認可ページの URL を作る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createGithubAuthorization
 *   participant G as GithubService
 *   U->>G: createGithubAuthorization
 *   G-->>U: url, state, verifier
 * ```
 *
 * @param input.redirectUri - GitHub から戻ってくる URL（コールバック）
 * @returns `url`（ブラウザの送り先）、`state` と `verifier`（Cookie に保持する）
 */
export const createGithubAuthorization = (input: z.infer<typeof CreateGithubAuthorizationInput>) =>
  GithubService.createGithubAuthorization({ redirectUri: input.redirectUri })

const CreateGithubSessionInput = z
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
    redirectUri: z.string().meta({
      description: '認可リクエストと同じコールバックの URL',
      example: 'http://localhost:8787/api/oauth/github/callback',
    }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: 'GitHub のコールバックでログインするための入力' })

/**
 * GitHub のコールバックでログインする。初回のログインではユーザーを登録する。
 *
 * ユーザーは GitHub のユーザー ID で探す。この ID は変わらない（GitHub のメールアドレスは
 * 変わりうる）。初回のログインでは、プライマリのメールアドレスを GitHub が確認済みのときだけ、その
 * アドレスで登録する。ほかのユーザーが登録済みのアドレスは、紐付けずに拒否する。2 つのアカウントの
 * 持ち主が別人かもしれないため。
 *
 * 2 段階認証を有効にしたユーザーにとって、GitHub は 1 段階目でしかない。答えは `secondFactor` で、
 * まだ誰もログインしていない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createGithubSession
 *   participant D as OauthDomain
 *   participant G as GithubService
 *   participant S as UserService（D1）
 *   participant F as TotpDomain
 *   participant T as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>D: readOauthCallback
 *   D-->>U: accepted（code と verifier を持つ）か rejected（OauthCallbackRejected）
 *   U->>G: readGithubAccount
 *   G-->>U: githubId, login, name, emails（失敗なら OauthProviderError）
 *   U->>D: makeGithubProfile
 *   D-->>U: verified（name と email を持つ）か unverified
 *   U->>S: readUserByGithubId
 *   S-->>U: user（初回のログインなら undefined）
 *   U->>D: readOauthLoginDecision
 *   D-->>U: logIn / askSecondFactor / register / refuse（EmailNotVerified）
 *   opt register（新しいユーザーの name と email を持つ）
 *     U->>S: readUserByEmail
 *     Note over U: アドレスが登録済み: EmailAlreadyRegistered
 *     U->>S: createGithubUser
 *     S-->>U: 完了（同時に届いたコールバックが先に登録していたら UniqueConstraintError）
 *     U->>S: readUserByGithubId
 *     S-->>U: user（その間に別のアカウントがアドレスを取っていたら undefined: EmailAlreadyRegistered）
 *     U->>F: readFirstStepDecision
 *     F-->>U: logIn か askSecondFactor
 *   end
 *   alt askSecondFactor（userId を持つ）
 *     U->>J: signSecondFactorToken
 *     J-->>U: secondFactorToken
 *   else logIn（user を持つ）
 *     U->>T: makeRefreshTokenFamilyExpiry
 *     U->>R: createRefreshTokenFamily
 *     U->>J: signAccessToken
 *     U->>J: signRefreshToken
 *     J-->>U: accessToken, refreshToken
 *   end
 * ```
 *
 * @param input.code - コールバックのクエリにある認可コード
 * @param input.state - コールバックのクエリにある `state`
 * @param input.expectedState - 認可リクエストで送った `state`（Cookie の値）
 * @param input.verifier - PKCE の verifier（Cookie の値）
 * @param input.redirectUri - 認可リクエストと同じコールバックの URL
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @returns `session`（`accessToken` と `refreshToken` を持つ）か、`secondFactor`（2 段階目の
 * 種類 `secondFactor` と `secondFactorToken` を持つ）。失敗すると OauthCallbackRejected
 * （自分が始めたコールバックではない）、EmailNotVerified（確認済みのアドレスが無い）、
 * EmailAlreadyRegistered（アドレスが登録済み）、OauthProviderError、DatabaseError のどれか
 */
export const createGithubSession = (input: z.infer<typeof CreateGithubSessionInput>) =>
  safeTry(async function* () {
    const callback = OauthDomain.readOauthCallback({
      code: input.code,
      state: input.state,
      expectedState: input.expectedState,
      verifier: input.verifier,
    })
    if (callback.type === 'rejected') {
      return err(oauthCallbackRejected())
    }
    const account = yield* GithubService.readGithubAccount({
      code: callback.code,
      verifier: callback.verifier,
      redirectUri: input.redirectUri,
    })
    const profile = OauthDomain.makeGithubProfile(account)
    const registered = yield* UserService.readUserByGithubId({ githubId: profile.githubId })
    const decision = OauthDomain.readOauthLoginDecision({ profile, registered })
    if (decision.type === 'refuse') {
      return err(emailNotVerified())
    }
    if (decision.type === 'register') {
      const taken = yield* UserService.readUserByEmail({ email: decision.email })
      if (taken !== undefined) {
        return err(emailAlreadyRegistered())
      }
      const created = await UserService.createGithubUser({
        githubId: profile.githubId,
        name: decision.name,
        email: decision.email,
      })
      // 同じアカウントのコールバックが同時に 2 つ届くと、2 つ目の挿入が GitHub のユーザー ID の
      // 一意制約に当たる。そのときは、1 つ目が登録したユーザーを次で読む。
      if (created.isErr() && created.error.type !== 'UniqueConstraintError') {
        return err(created.error)
      }
    }
    const user =
      registered ?? (yield* UserService.readUserByGithubId({ githubId: profile.githubId }))
    if (user === undefined) {
      // 当たったのはメールアドレスの一意制約。その間に、別のアカウントがそのアドレスを取った。
      return err(emailAlreadyRegistered())
    }
    // 登録されたことは、ログインしたことではない。いま登録したユーザーの 1 段階目の先も、domain に
    // 聞く。
    const login =
      decision.type === 'register' ? TotpDomain.readFirstStepDecision({ user }) : decision
    if (login.type === 'askSecondFactor') {
      const secondFactorToken = await JwtService.signSecondFactorToken({ userId: login.userId })
      return ok({ type: 'secondFactor', secondFactor: 'totp', secondFactorToken } as const)
    }
    const now = new Date()
    const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
      now,
      maxAge: REFRESH_TOKEN_MAX_AGE,
      familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
    })
    const family = yield* RefreshTokenService.createRefreshTokenFamily({
      userId: login.user.id,
      userAgent: input.userAgent,
      now,
      familyExpiresAt: expiry.familyExpiresAt,
      expiresAt: expiry.expiresAt,
    })
    const accessToken = await JwtService.signAccessToken({
      userId: login.user.id,
      deviceId: family.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: login.user.id,
      familyId: family.familyId,
      tokenId: family.tokenId,
      issuedAt: family.createdAt,
      expiresAt: family.expiresAt,
    })
    return ok({ type: 'session', accessToken, refreshToken } as const)
  })

const CreateGoogleAuthorizationInput = z
  .object({
    redirectUri: z.string().meta({
      description: 'Google から戻ってくる URL（コールバック）',
      example: 'http://localhost:8787/api/oauth/google/callback',
    }),
  })
  .readonly()
  .meta({ description: 'Google ログインを始めるための入力' })

/**
 * Google ログインを始める。新しい `state` と PKCE の verifier を作り、認可ページの URL を作る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createGoogleAuthorization
 *   participant G as GoogleService
 *   U->>G: createGoogleAuthorization
 *   G-->>U: url, state, verifier
 * ```
 *
 * @param input.redirectUri - Google から戻ってくる URL（コールバック）
 * @returns `url`（ブラウザの送り先）、`state` と `verifier`（Cookie に保持する）
 */
export const createGoogleAuthorization = (input: z.infer<typeof CreateGoogleAuthorizationInput>) =>
  GoogleService.createGoogleAuthorization({ redirectUri: input.redirectUri })

const CreateGoogleSessionInput = z
  .object({
    code: z.string().brand<'AuthorizationCode'>().optional().meta({
      description: 'コールバックのクエリにある認可コード',
      example: '4/0AX4XfWh',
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
    redirectUri: z.string().meta({
      description: '認可リクエストと同じコールバックの URL',
      example: 'http://localhost:8787/api/oauth/google/callback',
    }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: 'Google のコールバックでログインするための入力' })

/**
 * Google のコールバックでログインする。初回のログインではユーザーを登録する。
 *
 * ユーザーは Google のアカウント ID（`sub`）で探す。この ID は変わらない。初回のログインでは、
 * メールアドレスを Google が確認済みのときだけ、そのアドレスで登録する。ほかのユーザーが登録済みの
 * アドレスは、紐付けずに拒否する。2 つのアカウントの持ち主が別人かもしれないため。
 *
 * 2 段階認証を有効にしたユーザーにとって、Google は 1 段階目でしかない。答えは `secondFactor` で、
 * まだ誰もログインしていない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createGoogleSession
 *   participant D as OauthDomain
 *   participant G as GoogleService
 *   participant S as UserService（D1）
 *   participant F as TotpDomain
 *   participant T as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>D: readOauthCallback
 *   D-->>U: accepted（code と verifier を持つ）か rejected（OauthCallbackRejected）
 *   U->>G: readGoogleAccount
 *   G-->>U: googleSub, name, email, emailVerified（失敗なら OauthProviderError）
 *   U->>D: makeGoogleProfile
 *   D-->>U: verified（name と email を持つ）か unverified
 *   U->>S: readUserByGoogleSub
 *   S-->>U: user（初回のログインなら undefined）
 *   U->>D: readOauthLoginDecision
 *   D-->>U: logIn / askSecondFactor / register / refuse（EmailNotVerified）
 *   opt register（新しいユーザーの name と email を持つ）
 *     U->>S: readUserByEmail
 *     Note over U: アドレスが登録済み: EmailAlreadyRegistered
 *     U->>S: createGoogleUser
 *     S-->>U: 完了（同時に届いたコールバックが先に登録していたら UniqueConstraintError）
 *     U->>S: readUserByGoogleSub
 *     S-->>U: user（その間に別のアカウントがアドレスを取っていたら undefined: EmailAlreadyRegistered）
 *     U->>F: readFirstStepDecision
 *     F-->>U: logIn か askSecondFactor
 *   end
 *   alt askSecondFactor（userId を持つ）
 *     U->>J: signSecondFactorToken
 *     J-->>U: secondFactorToken
 *   else logIn（user を持つ）
 *     U->>T: makeRefreshTokenFamilyExpiry
 *     U->>R: createRefreshTokenFamily
 *     U->>J: signAccessToken
 *     U->>J: signRefreshToken
 *     J-->>U: accessToken, refreshToken
 *   end
 * ```
 *
 * @param input.code - コールバックのクエリにある認可コード
 * @param input.state - コールバックのクエリにある `state`
 * @param input.expectedState - 認可リクエストで送った `state`（Cookie の値）
 * @param input.verifier - PKCE の verifier（Cookie の値）
 * @param input.redirectUri - 認可リクエストと同じコールバックの URL
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @returns `session`（`accessToken` と `refreshToken` を持つ）か、`secondFactor`（2 段階目の
 * 種類 `secondFactor` と `secondFactorToken` を持つ）。失敗すると OauthCallbackRejected
 * （自分が始めたコールバックではない）、EmailNotVerified（確認済みのアドレスが無い）、
 * EmailAlreadyRegistered（アドレスが登録済み）、OauthProviderError、DatabaseError のどれか
 */
export const createGoogleSession = (input: z.infer<typeof CreateGoogleSessionInput>) =>
  safeTry(async function* () {
    const callback = OauthDomain.readOauthCallback({
      code: input.code,
      state: input.state,
      expectedState: input.expectedState,
      verifier: input.verifier,
    })
    if (callback.type === 'rejected') {
      return err(oauthCallbackRejected())
    }
    const account = yield* GoogleService.readGoogleAccount({
      code: callback.code,
      verifier: callback.verifier,
      redirectUri: input.redirectUri,
    })
    const profile = OauthDomain.makeGoogleProfile(account)
    const registered = yield* UserService.readUserByGoogleSub({ googleSub: profile.googleSub })
    const decision = OauthDomain.readOauthLoginDecision({ profile, registered })
    if (decision.type === 'refuse') {
      return err(emailNotVerified())
    }
    if (decision.type === 'register') {
      const taken = yield* UserService.readUserByEmail({ email: decision.email })
      if (taken !== undefined) {
        return err(emailAlreadyRegistered())
      }
      const created = await UserService.createGoogleUser({
        googleSub: profile.googleSub,
        name: decision.name,
        email: decision.email,
      })
      // 同じアカウントのコールバックが同時に 2 つ届くと、2 つ目の挿入が Google のアカウント ID の
      // 一意制約に当たる。そのときは、1 つ目が登録したユーザーを次で読む。
      if (created.isErr() && created.error.type !== 'UniqueConstraintError') {
        return err(created.error)
      }
    }
    const user =
      registered ?? (yield* UserService.readUserByGoogleSub({ googleSub: profile.googleSub }))
    if (user === undefined) {
      // 当たったのはメールアドレスの一意制約。その間に、別のアカウントがそのアドレスを取った。
      return err(emailAlreadyRegistered())
    }
    // 登録されたことは、ログインしたことではない。いま登録したユーザーの 1 段階目の先も、domain に
    // 聞く。
    const login =
      decision.type === 'register' ? TotpDomain.readFirstStepDecision({ user }) : decision
    if (login.type === 'askSecondFactor') {
      const secondFactorToken = await JwtService.signSecondFactorToken({ userId: login.userId })
      return ok({ type: 'secondFactor', secondFactor: 'totp', secondFactorToken } as const)
    }
    const now = new Date()
    const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
      now,
      maxAge: REFRESH_TOKEN_MAX_AGE,
      familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
    })
    const family = yield* RefreshTokenService.createRefreshTokenFamily({
      userId: login.user.id,
      userAgent: input.userAgent,
      now,
      familyExpiresAt: expiry.familyExpiresAt,
      expiresAt: expiry.expiresAt,
    })
    const accessToken = await JwtService.signAccessToken({
      userId: login.user.id,
      deviceId: family.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: login.user.id,
      familyId: family.familyId,
      tokenId: family.tokenId,
      issuedAt: family.createdAt,
      expiresAt: family.expiresAt,
    })
    return ok({ type: 'session', accessToken, refreshToken } as const)
  })
