import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'

import { DatabaseError, UniqueConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import {
  userActive,
  userDetail,
  userEmail,
  userLeave,
  userLoginGithub,
  userLoginGoogle,
  userLoginHashedPassword,
  userPasswordReset,
  userRefreshTokenFamily,
  users,
  userTmp,
  userTotp,
} from '@/db'

// 有効なユーザーを読む関数は、どれも `user_active` と `user_detail` を JOIN する。どちらも主キーが
// ユーザー ID なので 1 対 1 で、退会したユーザーは `user_active` に行が無いので見つからない。
// 親の `users` は読まない。

type ReadUserByEmailInput = {
  /** メールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
}

/**
 * メールアドレスを登録しているユーザーを探す（登録前の重複チェックに使う）。
 * `user_email.email` の一意インデックスで 1 行に絞られる。
 *
 * @returns ユーザー ID（`id`）。アドレスが未登録なら undefined
 * @throws DatabaseError
 */
export async function readUserByEmail(input: ReadUserByEmailInput) {
  try {
    const rows = await db
      .select({ id: userEmail.userId })
      .from(userEmail)
      .where(eq(userEmail.email, input.email))
      .limit(1)
    return rows.at(0)
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type ReadLoginByEmailInput = {
  /** メールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
}

/**
 * メールアドレスから有効なユーザーとパスワードのハッシュを探す。GitHub や Google で登録した
 * ユーザーはパスワードの行が無いので見つからない。`user_totp` との LEFT JOIN で、2 段階認証が
 * 有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）とパスワードのハッシュ
 *   （`hashedPassword`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readLoginByEmail(input: ReadLoginByEmailInput) {
  try {
    const rows = await db
      .select({
        id: userActive.userId,
        name: userDetail.name,
        email: userEmail.email,
        hashedPassword: userLoginHashedPassword.loginHashedPassword,
        totpUserId: userTotp.userId,
      })
      .from(userEmail)
      .innerJoin(userActive, eq(userActive.userId, userEmail.userId))
      .innerJoin(userDetail, eq(userDetail.userId, userActive.userId))
      .innerJoin(userLoginHashedPassword, eq(userLoginHashedPassword.userId, userActive.userId))
      .leftJoin(userTotp, eq(userTotp.userId, userActive.userId))
      .where(eq(userEmail.email, input.email))
      .limit(1)
    const row = rows.at(0)
    if (row === undefined) {
      return undefined
    }
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      hashedPassword: row.hashedPassword,
      totpEnabled: row.totpUserId !== null,
    }
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateUserInput = {
  /** 表示名 */
  readonly name: string
  /** 確認済みのメールアドレス。登録のリンクの仮登録のユーザー（`user_tmp`）から読んだもの */
  readonly email: string
  /** パスワードの bcrypt ハッシュ（平文のパスワードは渡さない） */
  readonly hashedPassword: string
}

/**
 * パスワードログインのユーザーを登録する。親の `users` に 1 行、属性・状態・メールアドレス・認証
 * 情報の子テーブルに 1 行ずつ入れ、そのアドレスの仮登録のユーザー（`user_tmp`）をすべて削除する。
 * 仮登録を本登録に移すのは 1 トランザクション（D1 の batch）なので、登録のリンクが使えるのは
 * 1 回だけ。同じリンクで 2 回目の登録をしても、アドレスの一意インデックスに当たって何も残らない。
 * `id` はここで発行する cuid2。
 *
 * @returns 登録したユーザー（`id` / `name` / `email` / `totpEnabled`）
 * @throws UniqueConstraintError アドレスがすでに登録されているとき。それ以外は DatabaseError
 */
export async function createUser(input: CreateUserInput) {
  const id = createId()
  try {
    await db.batch([
      db.insert(users).values({ id }),
      db.insert(userDetail).values({ userId: id, name: input.name }),
      db.insert(userActive).values({ userId: id }),
      db.insert(userEmail).values({ userId: id, email: input.email }),
      db
        .insert(userLoginHashedPassword)
        .values({ userId: id, loginHashedPassword: input.hashedPassword }),
      db.delete(userTmp).where(eq(userTmp.email, input.email)),
    ])
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('UNIQUE constraint failed')) {
      throw new UniqueConstraintError({ cause })
    }
    throw new DatabaseError({ cause })
  }
  return { id, name: input.name, email: input.email, totpEnabled: false }
}

type ReadUserByIdInput = {
  /** ユーザー ID */
  readonly userId: string
}

/**
 * ユーザー ID（検証済みのトークンの `sub`、またはテーブルの行の持ち主）から有効なユーザーを探す。
 * 退会したユーザーは見つからないので、持ち主が退会するとアクセストークンはすぐに使えなくなる。
 * `user_totp` との LEFT JOIN で、2 段階認証が有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readUserById(input: ReadUserByIdInput) {
  try {
    const rows = await db
      .select({
        id: userActive.userId,
        name: userDetail.name,
        email: userEmail.email,
        totpUserId: userTotp.userId,
      })
      .from(userActive)
      .innerJoin(userDetail, eq(userDetail.userId, userActive.userId))
      .innerJoin(userEmail, eq(userEmail.userId, userActive.userId))
      .leftJoin(userTotp, eq(userTotp.userId, userActive.userId))
      .where(eq(userActive.userId, input.userId))
      .limit(1)
    const row = rows.at(0)
    if (row === undefined) {
      return undefined
    }
    return { id: row.id, name: row.name, email: row.email, totpEnabled: row.totpUserId !== null }
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type ReadUserByGithubIdInput = {
  /** GitHub のユーザー ID（変わることがない） */
  readonly githubId: string
}

/**
 * GitHub のユーザー ID から有効なユーザーを探す。`user_totp` との LEFT JOIN で、2 段階認証が有効か
 * どうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readUserByGithubId(input: ReadUserByGithubIdInput) {
  try {
    const rows = await db
      .select({
        id: userActive.userId,
        name: userDetail.name,
        email: userEmail.email,
        totpUserId: userTotp.userId,
      })
      .from(userLoginGithub)
      .innerJoin(userActive, eq(userActive.userId, userLoginGithub.userId))
      .innerJoin(userDetail, eq(userDetail.userId, userActive.userId))
      .innerJoin(userEmail, eq(userEmail.userId, userActive.userId))
      .leftJoin(userTotp, eq(userTotp.userId, userActive.userId))
      .where(eq(userLoginGithub.githubId, input.githubId))
      .limit(1)
    const row = rows.at(0)
    if (row === undefined) {
      return undefined
    }
    return { id: row.id, name: row.name, email: row.email, totpEnabled: row.totpUserId !== null }
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateGithubUserInput = {
  /** 表示名 */
  readonly name: string
  /** GitHub が確認済みのメールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
  /** GitHub のユーザー ID（変わることがない） */
  readonly githubId: string
}

/**
 * GitHub ログインのユーザーを登録する。親の `users` に 1 行、属性・状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れる。パスワードの行は作らない。5 つの挿入は 1 トランザクション
 * （D1 の batch）。`id` はここで発行する cuid2。
 *
 * @returns 登録したユーザー（`id` / `name` / `email` / `totpEnabled`）
 * @throws UniqueConstraintError アドレスか GitHub のユーザー ID が同時に登録されたとき。
 *   それ以外は DatabaseError
 */
export async function createGithubUser(input: CreateGithubUserInput) {
  const id = createId()
  try {
    await db.batch([
      db.insert(users).values({ id }),
      db.insert(userDetail).values({ userId: id, name: input.name }),
      db.insert(userActive).values({ userId: id }),
      db.insert(userEmail).values({ userId: id, email: input.email }),
      db.insert(userLoginGithub).values({ userId: id, githubId: input.githubId }),
    ])
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('UNIQUE constraint failed')) {
      throw new UniqueConstraintError({ cause })
    }
    throw new DatabaseError({ cause })
  }
  return { id, name: input.name, email: input.email, totpEnabled: false }
}

type ReadUserByGoogleSubInput = {
  /** Google のアカウント ID（`sub`。変わることがない） */
  readonly googleSub: string
}

/**
 * Google のアカウント ID から有効なユーザーを探す。`user_totp` との LEFT JOIN で、2 段階認証が
 * 有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readUserByGoogleSub(input: ReadUserByGoogleSubInput) {
  try {
    const rows = await db
      .select({
        id: userActive.userId,
        name: userDetail.name,
        email: userEmail.email,
        totpUserId: userTotp.userId,
      })
      .from(userLoginGoogle)
      .innerJoin(userActive, eq(userActive.userId, userLoginGoogle.userId))
      .innerJoin(userDetail, eq(userDetail.userId, userActive.userId))
      .innerJoin(userEmail, eq(userEmail.userId, userActive.userId))
      .leftJoin(userTotp, eq(userTotp.userId, userActive.userId))
      .where(eq(userLoginGoogle.googleSub, input.googleSub))
      .limit(1)
    const row = rows.at(0)
    if (row === undefined) {
      return undefined
    }
    return { id: row.id, name: row.name, email: row.email, totpEnabled: row.totpUserId !== null }
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateGoogleUserInput = {
  /** 表示名 */
  readonly name: string
  /** Google が確認済みのメールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
  /** Google のアカウント ID（`sub`。変わることがない） */
  readonly googleSub: string
}

/**
 * Google ログインのユーザーを登録する。親の `users` に 1 行、属性・状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れる。パスワードの行は作らない。5 つの挿入は 1 トランザクション
 * （D1 の batch）。`id` はここで発行する cuid2。
 *
 * @returns 登録したユーザー（`id` / `name` / `email` / `totpEnabled`）
 * @throws UniqueConstraintError アドレスか Google のアカウント ID が同時に登録されたとき。
 *   それ以外は DatabaseError
 */
export async function createGoogleUser(input: CreateGoogleUserInput) {
  const id = createId()
  try {
    await db.batch([
      db.insert(users).values({ id }),
      db.insert(userDetail).values({ userId: id, name: input.name }),
      db.insert(userActive).values({ userId: id }),
      db.insert(userEmail).values({ userId: id, email: input.email }),
      db.insert(userLoginGoogle).values({ userId: id, googleSub: input.googleSub }),
    ])
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('UNIQUE constraint failed')) {
      throw new UniqueConstraintError({ cause })
    }
    throw new DatabaseError({ cause })
  }
  return { id, name: input.name, email: input.email, totpEnabled: false }
}

type UpdatePasswordInput = {
  /** パスワード再設定のリンクを使ったユーザーの ID */
  readonly userId: string
  /** 新しいパスワードの bcrypt ハッシュ（平文のパスワードは渡さない） */
  readonly hashedPassword: string
}

/**
 * ユーザーのパスワードを置き換える。認証情報の行は更新しない。古い行を削除し、新しい行を
 * 入れる。同じトランザクション（D1 の batch）で、すべてのログイン（リフレッシュトークンの系列）と
 * 残りの再設定のリンクも削除する。パスワードを知っていた人も、ログイン中だった人も、もう
 * 入れない。2 段階認証には触らない。
 *
 * @throws DatabaseError
 */
export async function updatePassword(input: UpdatePasswordInput) {
  try {
    await db.batch([
      db.delete(userLoginHashedPassword).where(eq(userLoginHashedPassword.userId, input.userId)),
      db
        .insert(userLoginHashedPassword)
        .values({ userId: input.userId, loginHashedPassword: input.hashedPassword }),
      db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.userId, input.userId)),
      db.delete(userPasswordReset).where(eq(userPasswordReset.userId, input.userId)),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type LeaveUserInput = {
  /** ユーザー ID */
  readonly userId: string
}

/**
 * ユーザーを退会させる。状態を `user_active` から `user_leave` に移し、すべてのログイン
 * （リフレッシュトークンの系列）を終わらせる。1 トランザクション（D1 の batch）。
 *
 * メールアドレスと GitHub / Google のアカウント ID は一意なので、ここで消す。残しておくと、同じ
 * アドレスやアカウントで登録し直せない。それ以外（名前・パスワードのハッシュ・2 段階認証など）は
 * 残っていても誰にも読めないので、日次の処理（`deleteStaleRows`）が `users` の行ごと消す。
 *
 * 2 つのリクエストが同時に退会しても、2 つ目は `ON CONFLICT DO NOTHING` により何もしない。
 *
 * @throws DatabaseError
 */
export async function leaveUser(input: LeaveUserInput) {
  try {
    await db.batch([
      db.delete(userActive).where(eq(userActive.userId, input.userId)),
      db.insert(userLeave).values({ userId: input.userId }).onConflictDoNothing(),
      db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.userId, input.userId)),
      db.delete(userEmail).where(eq(userEmail.userId, input.userId)),
      db.delete(userLoginGithub).where(eq(userLoginGithub.userId, input.userId)),
      db.delete(userLoginGoogle).where(eq(userLoginGoogle.userId, input.userId)),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
