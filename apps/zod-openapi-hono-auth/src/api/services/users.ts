import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'

import { DatabaseError, UniqueConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import {
  userActive,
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
  userTotpFailure,
  userTotpRecoveryCode,
  userTotpTmp,
  userTotpUse,
} from '@/db'

/**
 * 挿入の失敗で投げられたものを、この API のエラーに変える。値がすでにあったときは
 * UniqueConstraintError、それ以外は DatabaseError。
 */
function makeInsertError(cause: unknown) {
  return cause instanceof Error && cause.message.includes('UNIQUE constraint failed')
    ? new UniqueConstraintError({ cause })
    : new DatabaseError({ cause })
}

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
 * ユーザーはパスワードの行が無いので見つからない。`user_active` との INNER JOIN で、退会した
 * ユーザーは除かれる。`user_totp` との LEFT JOIN で、2 段階認証が有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）とパスワードのハッシュ
 *   （`hashedPassword`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readLoginByEmail(input: ReadLoginByEmailInput) {
  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: userEmail.email,
        hashedPassword: userLoginHashedPassword.loginHashedPassword,
        totpUserId: userTotp.userId,
      })
      .from(userEmail)
      .innerJoin(users, eq(users.id, userEmail.userId))
      .innerJoin(userActive, eq(userActive.userId, users.id))
      .innerJoin(userLoginHashedPassword, eq(userLoginHashedPassword.userId, users.id))
      .leftJoin(userTotp, eq(userTotp.userId, users.id))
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
 * パスワードログインのユーザーを登録する。親の `users` に 1 行、状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れ、そのアドレスの仮登録のユーザー（`user_tmp`）をすべて削除する。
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
      db.insert(users).values({ id, name: input.name }),
      db.insert(userActive).values({ userId: id }),
      db.insert(userEmail).values({ userId: id, email: input.email }),
      db
        .insert(userLoginHashedPassword)
        .values({ userId: id, loginHashedPassword: input.hashedPassword }),
      db.delete(userTmp).where(eq(userTmp.email, input.email)),
    ])
  } catch (cause) {
    throw makeInsertError(cause)
  }
  return { id, name: input.name, email: input.email, totpEnabled: false }
}

type ReadUserByIdInput = {
  /** ユーザー ID */
  readonly userId: string
}

/**
 * ユーザー ID（検証済みのトークンの `sub`、またはテーブルの行の持ち主）から有効なユーザーを探す。
 * `user_active` との INNER JOIN で退会したユーザーは除かれるので、持ち主が退会するとアクセス
 * トークンはすぐに使えなくなる。`user_totp` との LEFT JOIN で、2 段階認証が有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readUserById(input: ReadUserByIdInput) {
  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: userEmail.email,
        totpUserId: userTotp.userId,
      })
      .from(users)
      .innerJoin(userActive, eq(userActive.userId, users.id))
      .innerJoin(userEmail, eq(userEmail.userId, users.id))
      .leftJoin(userTotp, eq(userTotp.userId, users.id))
      .where(eq(users.id, input.userId))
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
 * GitHub のユーザー ID から有効なユーザーを探す。`user_active` との INNER JOIN で、退会した
 * ユーザーは除かれる。`user_totp` との LEFT JOIN で、2 段階認証が有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readUserByGithubId(input: ReadUserByGithubIdInput) {
  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: userEmail.email,
        totpUserId: userTotp.userId,
      })
      .from(userLoginGithub)
      .innerJoin(users, eq(users.id, userLoginGithub.userId))
      .innerJoin(userActive, eq(userActive.userId, users.id))
      .innerJoin(userEmail, eq(userEmail.userId, users.id))
      .leftJoin(userTotp, eq(userTotp.userId, users.id))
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
 * GitHub ログインのユーザーを登録する。親の `users` に 1 行、状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れる。パスワードの行は作らない。4 つの挿入は 1 トランザクション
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
      db.insert(users).values({ id, name: input.name }),
      db.insert(userActive).values({ userId: id }),
      db.insert(userEmail).values({ userId: id, email: input.email }),
      db.insert(userLoginGithub).values({ userId: id, githubId: input.githubId }),
    ])
  } catch (cause) {
    throw makeInsertError(cause)
  }
  return { id, name: input.name, email: input.email, totpEnabled: false }
}

type ReadUserByGoogleSubInput = {
  /** Google のアカウント ID（`sub`。変わることがない） */
  readonly googleSub: string
}

/**
 * Google のアカウント ID から有効なユーザーを探す。`user_active` との INNER JOIN で、退会した
 * ユーザーは除かれる。`user_totp` との LEFT JOIN で、2 段階認証が有効かどうかが分かる。
 *
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined
 * @throws DatabaseError
 */
export async function readUserByGoogleSub(input: ReadUserByGoogleSubInput) {
  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: userEmail.email,
        totpUserId: userTotp.userId,
      })
      .from(userLoginGoogle)
      .innerJoin(users, eq(users.id, userLoginGoogle.userId))
      .innerJoin(userActive, eq(userActive.userId, users.id))
      .innerJoin(userEmail, eq(userEmail.userId, users.id))
      .leftJoin(userTotp, eq(userTotp.userId, users.id))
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
 * Google ログインのユーザーを登録する。親の `users` に 1 行、状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れる。パスワードの行は作らない。4 つの挿入は 1 トランザクション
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
      db.insert(users).values({ id, name: input.name }),
      db.insert(userActive).values({ userId: id }),
      db.insert(userEmail).values({ userId: id, email: input.email }),
      db.insert(userLoginGoogle).values({ userId: id, googleSub: input.googleSub }),
    ])
  } catch (cause) {
    throw makeInsertError(cause)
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
 * （リフレッシュトークンの系列）、認証情報（パスワード / GitHub / Google）、残っている
 * パスワード再設定のリンク、2 段階認証（秘密、進行中の設定、受け付けた時間ステップ、間違った
 * コード、リカバリーコード）、メールアドレスを削除する。親の `users` の行は残す（更新も削除も
 * しない）。1 トランザクション（D1 の batch）。2 つのリクエストが同時に退会しても、2 つ目は
 * `ON CONFLICT DO NOTHING` により何もしない。
 *
 * @throws DatabaseError
 */
export async function leaveUser(input: LeaveUserInput) {
  try {
    await db.batch([
      db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.userId, input.userId)),
      db.delete(userLoginHashedPassword).where(eq(userLoginHashedPassword.userId, input.userId)),
      db.delete(userLoginGithub).where(eq(userLoginGithub.userId, input.userId)),
      db.delete(userLoginGoogle).where(eq(userLoginGoogle.userId, input.userId)),
      db.delete(userPasswordReset).where(eq(userPasswordReset.userId, input.userId)),
      db.delete(userTotp).where(eq(userTotp.userId, input.userId)),
      db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
      db.delete(userTotpUse).where(eq(userTotpUse.userId, input.userId)),
      db.delete(userTotpFailure).where(eq(userTotpFailure.userId, input.userId)),
      db.delete(userTotpRecoveryCode).where(eq(userTotpRecoveryCode.userId, input.userId)),
      db.delete(userEmail).where(eq(userEmail.userId, input.userId)),
      db.delete(userActive).where(eq(userActive.userId, input.userId)),
      db.insert(userLeave).values({ userId: input.userId }).onConflictDoNothing(),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
