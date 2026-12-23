import { REFRESH_TOKEN_FAMILY_MAX_AGE, REFRESH_TOKEN_MAX_AGE } from '@/api/constants'
import * as RefreshTokenDomain from '@/api/domain'
import { ConflictError, UnauthorizedError, UniqueConstraintError } from '@/api/errors'
import * as JwtService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTmpService from '@/api/services'

type CreateUserInput = {
  /** メールで送った登録のリンクのトークン */
  readonly token: string
  /** 表示名 */
  readonly name: string
  /** 平文のパスワード。ここでハッシュ化する */
  readonly password: string
}

/**
 * メールのリンクのトークンで登録を終え、同時にログインする。
 *
 * メールアドレスは入力に無い。リンクを送った先のアドレスを、仮登録のユーザー（`user_tmp`）から
 * 読む。名前とパスワードは、メールを開いた人がここで決める。他人のアドレスで登録を始めても、
 * その人が後で確かめるアカウントにパスワードを仕込むことはできない。
 *
 * パスワードは bcrypt でハッシュ化してから保存する。その間にアドレスが登録された場合（GitHub や
 * Google でのログイン、同じリンクを同時に 2 回送った）は、書き込みが一意制約に当たり、
 * ConflictError になる。
 *
 * @returns `user`（`id` / `name` / `email` / `totpEnabled`）、`accessToken`、`refreshToken`
 * @throws UnauthorizedError（リンクが通らない）、ConflictError（アドレスが登録済み）、
 *   DatabaseError を投げる
 */
export async function createUser(input: CreateUserInput) {
  const now = new Date()
  const tmp = await UserTmpService.readUserTmp({ token: input.token, now })
  if (tmp === undefined) {
    throw new UnauthorizedError('リンクが無効か、期限が切れています。')
  }
  const hashedPassword = await PasswordService.hashPassword({ password: input.password })
  const user = await registerUser({ name: input.name, email: tmp.email, hashedPassword })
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
  return { user, accessToken, refreshToken }
}

type RegisterUserInput = {
  /** 表示名 */
  readonly name: string
  /** 確認済みのメールアドレス。仮登録のユーザー（`user_tmp`）から読んだもの */
  readonly email: string
  /** パスワードの bcrypt ハッシュ */
  readonly hashedPassword: string
}

/**
 * 登録するユーザーを挿入する（createUser の一部）。メールアドレスの一意制約に当たった場合は、
 * メールを送ってからリンクが開かれるまでの間に、そのアドレスが登録されている（ConflictError）。
 */
async function registerUser(input: RegisterUserInput) {
  try {
    return await UserService.createUser(input)
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new ConflictError('このメールアドレスはすでに登録されています。')
    }
    throw error
  }
}

type ReadMeInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
}

/**
 * ログイン中のユーザーを返す。
 *
 * アクセストークンはデータベース無しで検証するので、持ち主が退会してからも最大 5 分は有効な
 * ままになる。ここでユーザーを読むので、退会済みのユーザーは見つからない。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）
 * @throws ユーザーが退会済みなら UnauthorizedError を投げる。ほかに DatabaseError
 */
export async function readMe(input: ReadMeInput) {
  const user = await UserService.readUserById({ userId: input.userId })
  if (user === undefined) {
    throw new UnauthorizedError('ログインしていません。')
  }
  return user
}

type DeleteMeInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
}

/**
 * ログイン中のユーザーを退会させる。そのユーザーのログインもすべて終わる。
 *
 * @throws DatabaseError を投げる
 */
export async function deleteMe(input: DeleteMeInput) {
  await UserService.leaveUser({ userId: input.userId })
}
