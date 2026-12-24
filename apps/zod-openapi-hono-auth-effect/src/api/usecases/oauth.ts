import { DateTime, Effect, Result } from 'effect'
import * as z from 'zod'

import { REFRESH_TOKEN_FAMILY_MAX_AGE, REFRESH_TOKEN_MAX_AGE } from '@/api/constants'
import * as OauthDomain from '@/api/domain'
import * as RefreshTokenDomain from '@/api/domain'
import { ConflictError, UnauthorizedError } from '@/api/errors'
import * as GithubService from '@/api/services'
import * as GoogleService from '@/api/services'
import * as JwtService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'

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
export const createGithubAuthorization = Effect.fn('createGithubAuthorization')(function* (
  input: z.infer<typeof CreateGithubAuthorizationInput>,
) {
  return yield* GithubService.createGithubAuthorization({ redirectUri: input.redirectUri })
})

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
 * GitHub のコールバックでログインする。初回のログインではユーザーを登録する。2 段階認証が有効な
 * ユーザーにとって、これは 1 段階目でしかない。返すのは 2 段階目のトークンで、まだ誰も
 * ログインしていない。GitHub が確かめたのはユーザーが誰かで、スマートフォンを
 * 持っているかどうかではない。
 *
 * ユーザーは GitHub のユーザー ID で探す。この ID は変わらない（GitHub のメールアドレスは
 * 変わりうる）。初回のログインでは、プライマリのメールアドレスを GitHub が確認済みのときだけ、その
 * アドレスで登録する。ほかのユーザーが登録済みのアドレスは、紐付けずに拒否する。2 つのアカウントの
 * 持ち主が別人かもしれないため。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createGithubSession
 *   participant D as OauthDomain
 *   participant G as GithubService
 *   participant S as UserService（D1）
 *   participant T as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>D: readOauthCallback
 *   D-->>U: code, verifier（state が一致しなければ undefined: UnauthorizedError）
 *   U->>G: readGithubAccount
 *   G-->>U: githubId, login, name, emails（失敗なら OauthProviderError）
 *   U->>D: makeGithubProfile
 *   D-->>U: githubId, name, email（確認済みのプライマリのアドレス。無ければ undefined）
 *   U->>S: readUserByGithubId
 *   S-->>U: user（初回のログインなら undefined）
 *   opt 初回のログイン
 *     Note over U: 確認済みのアドレスが無い: UnauthorizedError
 *     U->>S: readUserByEmail
 *     Note over U: アドレスが登録済み: ConflictError
 *     U->>S: createGithubUser
 *     S-->>U: 完了（同時に届いたコールバックが先に登録していたら UniqueConstraintError）
 *     U->>S: readUserByGithubId
 *     S-->>U: user（その間に別のアカウントがアドレスを取っていたら undefined: ConflictError）
 *   end
 *   alt 2 段階認証が有効
 *     U->>J: signSecondFactorToken
 *     J-->>U: secondFactorToken（まだログインしていない）
 *   else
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
 * @returns `{ type: 'session', accessToken, refreshToken }`、または 2 段階目が残っているなら
 * `{ type: 'second-factor', secondFactor, secondFactorToken }`。失敗すると
 * UnauthorizedError（自分が始めたコールバックではない、または確認済みのアドレスが無い）、
 * ConflictError（アドレスが登録済み）、OauthProviderError、DatabaseError のどれか
 */
export const createGithubSession = Effect.fn('createGithubSession')(function* (
  input: z.infer<typeof CreateGithubSessionInput>,
) {
  const callback = OauthDomain.readOauthCallback({
    code: input.code,
    state: input.state,
    expectedState: input.expectedState,
    verifier: input.verifier,
  })
  if (callback === undefined) {
    return yield* new UnauthorizedError({ message: 'state が一致しません。' })
  }
  const account = yield* GithubService.readGithubAccount({
    code: callback.code,
    verifier: callback.verifier,
    redirectUri: input.redirectUri,
  })
  const profile = OauthDomain.makeGithubProfile(account)
  const registered = yield* UserService.readUserByGithubId({ githubId: profile.githubId })
  if (registered === undefined) {
    if (profile.email === undefined) {
      return yield* new UnauthorizedError({
        message: 'このアカウントには確認済みのメールアドレスがありません。',
      })
    }
    const taken = yield* UserService.readUserByEmail({ email: profile.email })
    if (taken !== undefined) {
      return yield* new ConflictError({ message: 'このメールアドレスはすでに登録されています。' })
    }
    const created = yield* Effect.result(
      UserService.createGithubUser({
        githubId: profile.githubId,
        name: profile.name,
        email: profile.email,
      }),
    )
    // 同じアカウントのコールバックが同時に 2 つ届くと、2 つ目の挿入が GitHub のユーザー ID の
    // 一意制約に当たる。そのときは、1 つ目が登録したユーザーを次で読む。
    if (Result.isFailure(created) && created.failure._tag !== 'UniqueConstraintError') {
      return yield* created.failure
    }
  }
  const user = registered ?? (yield* UserService.readUserByGithubId({ githubId: profile.githubId }))
  if (user === undefined) {
    // 当たったのはメールアドレスの一意制約。その間に、別のアカウントがそのアドレスを取った。
    return yield* new ConflictError({ message: 'このメールアドレスはすでに登録されています。' })
  }
  if (user.totpEnabled) {
    const secondFactorToken = yield* JwtService.signSecondFactorToken({ userId: user.id })
    return { type: 'second-factor', secondFactor: 'totp', secondFactorToken } as const
  }
  const now = yield* DateTime.nowAsDate
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = yield* RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = yield* JwtService.signAccessToken({
    userId: user.id,
    deviceId: family.familyId,
  })
  const refreshToken = yield* JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { type: 'session', accessToken, refreshToken } as const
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
export const createGoogleAuthorization = Effect.fn('createGoogleAuthorization')(function* (
  input: z.infer<typeof CreateGoogleAuthorizationInput>,
) {
  return yield* GoogleService.createGoogleAuthorization({ redirectUri: input.redirectUri })
})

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
 * Google のコールバックでログインする。初回のログインではユーザーを登録する。2 段階認証が有効な
 * ユーザーにとって、これは 1 段階目でしかない。返すのは 2 段階目のトークンで、まだ誰も
 * ログインしていない。Google が確かめたのはユーザーが誰かで、スマートフォンを
 * 持っているかどうかではない。
 *
 * ユーザーは Google のアカウント ID（`sub`）で探す。この ID は変わらない。初回のログインでは、
 * メールアドレスを Google が確認済みのときだけ、そのアドレスで登録する。ほかのユーザーが登録済みの
 * アドレスは、紐付けずに拒否する。2 つのアカウントの持ち主が別人かもしれないため。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createGoogleSession
 *   participant D as OauthDomain
 *   participant G as GoogleService
 *   participant S as UserService（D1）
 *   participant T as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>D: readOauthCallback
 *   D-->>U: code, verifier（state が一致しなければ undefined: UnauthorizedError）
 *   U->>G: readGoogleAccount
 *   G-->>U: googleSub, name, email, emailVerified（失敗なら OauthProviderError）
 *   U->>D: makeGoogleProfile
 *   D-->>U: googleSub, name, email（確認済みのアドレス。無ければ undefined）
 *   U->>S: readUserByGoogleSub
 *   S-->>U: user（初回のログインなら undefined）
 *   opt 初回のログイン
 *     Note over U: 確認済みのアドレスが無い: UnauthorizedError
 *     U->>S: readUserByEmail
 *     Note over U: アドレスが登録済み: ConflictError
 *     U->>S: createGoogleUser
 *     S-->>U: 完了（同時に届いたコールバックが先に登録していたら UniqueConstraintError）
 *     U->>S: readUserByGoogleSub
 *     S-->>U: user（その間に別のアカウントがアドレスを取っていたら undefined: ConflictError）
 *   end
 *   alt 2 段階認証が有効
 *     U->>J: signSecondFactorToken
 *     J-->>U: secondFactorToken（まだログインしていない）
 *   else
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
 * @returns `{ type: 'session', accessToken, refreshToken }`、または 2 段階目が残っているなら
 * `{ type: 'second-factor', secondFactor, secondFactorToken }`。失敗すると
 * UnauthorizedError（自分が始めたコールバックではない、または確認済みのアドレスが無い）、
 * ConflictError（アドレスが登録済み）、OauthProviderError、DatabaseError のどれか
 */
export const createGoogleSession = Effect.fn('createGoogleSession')(function* (
  input: z.infer<typeof CreateGoogleSessionInput>,
) {
  const callback = OauthDomain.readOauthCallback({
    code: input.code,
    state: input.state,
    expectedState: input.expectedState,
    verifier: input.verifier,
  })
  if (callback === undefined) {
    return yield* new UnauthorizedError({ message: 'state が一致しません。' })
  }
  const account = yield* GoogleService.readGoogleAccount({
    code: callback.code,
    verifier: callback.verifier,
    redirectUri: input.redirectUri,
  })
  const profile = OauthDomain.makeGoogleProfile(account)
  const registered = yield* UserService.readUserByGoogleSub({ googleSub: profile.googleSub })
  if (registered === undefined) {
    if (profile.email === undefined) {
      return yield* new UnauthorizedError({
        message: 'このアカウントには確認済みのメールアドレスがありません。',
      })
    }
    const taken = yield* UserService.readUserByEmail({ email: profile.email })
    if (taken !== undefined) {
      return yield* new ConflictError({ message: 'このメールアドレスはすでに登録されています。' })
    }
    const created = yield* Effect.result(
      UserService.createGoogleUser({
        googleSub: profile.googleSub,
        name: profile.name,
        email: profile.email,
      }),
    )
    // 同じアカウントのコールバックが同時に 2 つ届くと、2 つ目の挿入が Google のアカウント ID の
    // 一意制約に当たる。そのときは、1 つ目が登録したユーザーを次で読む。
    if (Result.isFailure(created) && created.failure._tag !== 'UniqueConstraintError') {
      return yield* created.failure
    }
  }
  const user =
    registered ?? (yield* UserService.readUserByGoogleSub({ googleSub: profile.googleSub }))
  if (user === undefined) {
    // 当たったのはメールアドレスの一意制約。その間に、別のアカウントがそのアドレスを取った。
    return yield* new ConflictError({ message: 'このメールアドレスはすでに登録されています。' })
  }
  if (user.totpEnabled) {
    const secondFactorToken = yield* JwtService.signSecondFactorToken({ userId: user.id })
    return { type: 'second-factor', secondFactor: 'totp', secondFactorToken } as const
  }
  const now = yield* DateTime.nowAsDate
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = yield* RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = yield* JwtService.signAccessToken({
    userId: user.id,
    deviceId: family.familyId,
  })
  const refreshToken = yield* JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { type: 'session', accessToken, refreshToken } as const
})
