import { REFRESH_TOKEN_FAMILY_MAX_AGE, REFRESH_TOKEN_MAX_AGE } from '@/api/constants'
import * as OauthDomain from '@/api/domain'
import * as RefreshTokenDomain from '@/api/domain'
import { ConflictError, UnauthorizedError, UniqueConstraintError } from '@/api/errors'
import * as GithubService from '@/api/services'
import * as GoogleService from '@/api/services'
import * as JwtService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'

type CreateGithubAuthorizationInput = {
  /** GitHub から戻ってくる URL（コールバック） */
  readonly redirectUri: string
}

/**
 * GitHub ログインを始める。新しい `state` と PKCE の verifier を作り、認可ページの URL を作る。
 *
 * @returns `url`（ブラウザの送り先）、`state` と `verifier`（Cookie に保持する）
 */
export function createGithubAuthorization(input: CreateGithubAuthorizationInput) {
  return GithubService.createGithubAuthorization({ redirectUri: input.redirectUri })
}

type CreateGithubSessionInput = {
  /** コールバックのクエリにある認可コード */
  readonly code: string | undefined
  /** コールバックのクエリにある `state` */
  readonly state: string | undefined
  /** 認可リクエストで送った `state`（Cookie の値） */
  readonly expectedState: string | undefined
  /** PKCE の verifier（Cookie の値） */
  readonly verifier: string | undefined
  /** 認可リクエストと同じコールバックの URL */
  readonly redirectUri: string
  /** ログインに使ったブラウザの User-Agent。送ってこなければ undefined */
  readonly userAgent: string | undefined
}

/**
 * GitHub のコールバックでログインする。初回のログインではユーザーを登録する。
 *
 * ユーザーは GitHub のユーザー ID で探す。この ID は変わらない（GitHub のメールアドレスは
 * 変わりうる）。初回のログインでは、プライマリのメールアドレスを GitHub が確認済みのとき
 * だけ、そのアドレスで登録する。ほかのユーザーが登録済みのアドレスは、紐付けずに拒否する。
 * 2 つのアカウントの持ち主が別人かもしれないため。
 *
 * ユーザーが 2 段階認証を有効にしていれば、まだログインにはならない。GitHub が示したのは
 * 1 段階目だけなので、代わりに 2 段階目のトークンを返す。
 *
 * @returns `{ type: 'session', accessToken, refreshToken }`、または 2 段階目が残っているなら
 *   `{ type: 'second-factor', secondFactor, secondFactorToken }`
 * @throws UnauthorizedError（自分が始めたコールバックではない、または確認済みのアドレスが
 *   無い）、ConflictError（アドレスが登録済み）、OauthProviderError、DatabaseError を投げる
 */
export async function createGithubSession(input: CreateGithubSessionInput) {
  const callback = OauthDomain.readOauthCallback({
    code: input.code,
    state: input.state,
    expectedState: input.expectedState,
    verifier: input.verifier,
  })
  if (callback === undefined) {
    throw new UnauthorizedError('state が一致しません。')
  }
  const account = await GithubService.readGithubAccount({
    code: callback.code,
    verifier: callback.verifier,
    redirectUri: input.redirectUri,
  })
  const profile = OauthDomain.makeGithubProfile(account)
  const registered = await UserService.readUserByGithubId({ githubId: profile.githubId })
  if (registered === undefined) {
    if (profile.email === undefined) {
      throw new UnauthorizedError('このアカウントには確認済みのメールアドレスがありません。')
    }
    const taken = await UserService.readUserByEmail({ email: profile.email })
    if (taken !== undefined) {
      throw new ConflictError('このメールアドレスはすでに登録されています。')
    }
    try {
      await UserService.createGithubUser({
        githubId: profile.githubId,
        name: profile.name,
        email: profile.email,
      })
    } catch (error) {
      // 同じアカウントのコールバックが同時に 2 つ届くと、2 つ目の挿入が GitHub のユーザー ID の
      // 一意制約に当たる。そのときは、1 つ目が登録したユーザーを次で読む。
      if (!(error instanceof UniqueConstraintError)) throw error
    }
  }
  const user = registered ?? (await UserService.readUserByGithubId({ githubId: profile.githubId }))
  if (user === undefined) {
    // 当たったのはメールアドレスの一意制約。その間に、別のアカウントがそのアドレスを取った。
    throw new ConflictError('このメールアドレスはすでに登録されています。')
  }
  if (user.totpEnabled) {
    const secondFactorToken = await JwtService.signSecondFactorToken({ userId: user.id })
    return { type: 'second-factor', secondFactor: 'totp', secondFactorToken } as const
  }
  const now = new Date()
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = await RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = await JwtService.signAccessToken({
    userId: user.id,
    deviceId: family.familyId,
  })
  const refreshToken = await JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { type: 'session', accessToken, refreshToken } as const
}

type CreateGoogleAuthorizationInput = {
  /** Google から戻ってくる URL（コールバック） */
  readonly redirectUri: string
}

/**
 * Google ログインを始める。新しい `state` と PKCE の verifier を作り、認可ページの URL を作る。
 *
 * @returns `url`（ブラウザの送り先）、`state` と `verifier`（Cookie に保持する）
 */
export function createGoogleAuthorization(input: CreateGoogleAuthorizationInput) {
  return GoogleService.createGoogleAuthorization({ redirectUri: input.redirectUri })
}

type CreateGoogleSessionInput = {
  /** コールバックのクエリにある認可コード */
  readonly code: string | undefined
  /** コールバックのクエリにある `state` */
  readonly state: string | undefined
  /** 認可リクエストで送った `state`（Cookie の値） */
  readonly expectedState: string | undefined
  /** PKCE の verifier（Cookie の値） */
  readonly verifier: string | undefined
  /** 認可リクエストと同じコールバックの URL */
  readonly redirectUri: string
  /** ログインに使ったブラウザの User-Agent。送ってこなければ undefined */
  readonly userAgent: string | undefined
}

/**
 * Google のコールバックでログインする。初回のログインではユーザーを登録する。
 *
 * ユーザーは Google のアカウント ID（`sub`）で探す。この ID は変わらない。初回のログイン
 * では、メールアドレスを Google が確認済みのときだけ、そのアドレスで登録する。ほかの
 * ユーザーが登録済みのアドレスは、紐付けずに拒否する。2 つのアカウントの持ち主が別人かも
 * しれないため。
 *
 * ユーザーが 2 段階認証を有効にしていれば、まだログインにはならない。Google が示したのは
 * 1 段階目だけなので、代わりに 2 段階目のトークンを返す。
 *
 * @returns `{ type: 'session', accessToken, refreshToken }`、または 2 段階目が残っているなら
 *   `{ type: 'second-factor', secondFactor, secondFactorToken }`
 * @throws UnauthorizedError（自分が始めたコールバックではない、または確認済みのアドレスが
 *   無い）、ConflictError（アドレスが登録済み）、OauthProviderError、DatabaseError を投げる
 */
export async function createGoogleSession(input: CreateGoogleSessionInput) {
  const callback = OauthDomain.readOauthCallback({
    code: input.code,
    state: input.state,
    expectedState: input.expectedState,
    verifier: input.verifier,
  })
  if (callback === undefined) {
    throw new UnauthorizedError('state が一致しません。')
  }
  const account = await GoogleService.readGoogleAccount({
    code: callback.code,
    verifier: callback.verifier,
    redirectUri: input.redirectUri,
  })
  const profile = OauthDomain.makeGoogleProfile(account)
  const registered = await UserService.readUserByGoogleSub({ googleSub: profile.googleSub })
  if (registered === undefined) {
    if (profile.email === undefined) {
      throw new UnauthorizedError('このアカウントには確認済みのメールアドレスがありません。')
    }
    const taken = await UserService.readUserByEmail({ email: profile.email })
    if (taken !== undefined) {
      throw new ConflictError('このメールアドレスはすでに登録されています。')
    }
    try {
      await UserService.createGoogleUser({
        googleSub: profile.googleSub,
        name: profile.name,
        email: profile.email,
      })
    } catch (error) {
      // 同じアカウントのコールバックが同時に 2 つ届くと、2 つ目の挿入が Google のアカウント ID の
      // 一意制約に当たる。そのときは、1 つ目が登録したユーザーを次で読む。
      if (!(error instanceof UniqueConstraintError)) throw error
    }
  }
  const user =
    registered ?? (await UserService.readUserByGoogleSub({ googleSub: profile.googleSub }))
  if (user === undefined) {
    // 当たったのはメールアドレスの一意制約。その間に、別のアカウントがそのアドレスを取った。
    throw new ConflictError('このメールアドレスはすでに登録されています。')
  }
  if (user.totpEnabled) {
    const secondFactorToken = await JwtService.signSecondFactorToken({ userId: user.id })
    return { type: 'second-factor', secondFactor: 'totp', secondFactorToken } as const
  }
  const now = new Date()
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = await RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = await JwtService.signAccessToken({
    userId: user.id,
    deviceId: family.familyId,
  })
  const refreshToken = await JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { type: 'session', accessToken, refreshToken } as const
}
