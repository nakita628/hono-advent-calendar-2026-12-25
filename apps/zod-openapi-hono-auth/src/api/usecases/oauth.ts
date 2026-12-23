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
  const user = registered ?? (await createGithubUser(profile))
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
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = await JwtService.signAccessToken({ userId: user.id })
  const refreshToken = await JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { type: 'session', accessToken, refreshToken } as const
}

type CreateGithubUserInput = {
  /** GitHub のユーザー ID（変わらない） */
  readonly githubId: string
  /** 表示名 */
  readonly name: string
  /** 確認済みのプライマリのメールアドレス。無ければ undefined */
  readonly email: string | undefined
}

/**
 * GitHub の初回ログインのユーザーを登録する（createGithubSession の後半）。
 *
 * 同じアカウントのコールバックが同時に 2 つ届くことがある。どちらもユーザーを見つけられず、
 * 2 つ目の挿入が GitHub のユーザー ID の一意制約に当たる。その場合は、1 つ目が登録した
 * ユーザーを読み直して使う。当たったのがメールアドレスの一意制約なら、その間に別の
 * アカウントがそのアドレスを取ったということなので、直前の確認と同じ ConflictError にする。
 */
async function createGithubUser(input: CreateGithubUserInput) {
  if (input.email === undefined) {
    throw new UnauthorizedError('このアカウントには確認済みのメールアドレスがありません。')
  }
  const taken = await UserService.readUserByEmail({ email: input.email })
  if (taken !== undefined) {
    throw new ConflictError('このメールアドレスはすでに登録されています。')
  }
  try {
    return await UserService.createGithubUser({
      githubId: input.githubId,
      name: input.name,
      email: input.email,
    })
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error
  }
  const raced = await UserService.readUserByGithubId({ githubId: input.githubId })
  if (raced === undefined) {
    throw new ConflictError('このメールアドレスはすでに登録されています。')
  }
  return raced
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
  const user = registered ?? (await createGoogleUser(profile))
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
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = await JwtService.signAccessToken({ userId: user.id })
  const refreshToken = await JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { type: 'session', accessToken, refreshToken } as const
}

type CreateGoogleUserInput = {
  /** Google のアカウント ID（`sub`。変わらない） */
  readonly googleSub: string
  /** 表示名 */
  readonly name: string
  /** 確認済みのメールアドレス。無ければ undefined */
  readonly email: string | undefined
}

/**
 * Google の初回ログインのユーザーを登録する（createGoogleSession の後半）。一意制約の扱いは
 * createGithubUser と同じ。同時に届いたコールバックが登録したユーザーは読み直し、その間に
 * 取られたアドレスは ConflictError にする。
 */
async function createGoogleUser(input: CreateGoogleUserInput) {
  if (input.email === undefined) {
    throw new UnauthorizedError('このアカウントには確認済みのメールアドレスがありません。')
  }
  const taken = await UserService.readUserByEmail({ email: input.email })
  if (taken !== undefined) {
    throw new ConflictError('このメールアドレスはすでに登録されています。')
  }
  try {
    return await UserService.createGoogleUser({
      googleSub: input.googleSub,
      name: input.name,
      email: input.email,
    })
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error
  }
  const raced = await UserService.readUserByGoogleSub({ googleSub: input.googleSub })
  if (raced === undefined) {
    throw new ConflictError('このメールアドレスはすでに登録されています。')
  }
  return raced
}
