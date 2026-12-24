import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { Effect } from 'effect'
import * as z from 'zod'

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

const ReadUserByEmailInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: 'メールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
  })
  .readonly()
  .meta({ description: 'メールアドレスを登録しているユーザーを探すための入力' })

/**
 * メールアドレスを登録しているユーザーを探す（登録前の重複チェックに使う）。
 * 一意インデックス `user_email_email_key` で 1 行に絞られる。
 *
 * ```mermaid
 * erDiagram
 *   user_email {
 *     string userId FK "読む"
 *     string email UK "= email"
 *   }
 * ```
 *
 * ```sql
 * SELECT userId FROM user_email WHERE email = ? LIMIT 1
 * ```
 *
 * @param input.email - メールアドレス（前後の空白を除き、小文字にしたもの）
 * @returns ユーザー ID（`id`）。アドレスが未登録なら undefined。失敗すると DatabaseError
 */
export const readUserByEmail = Effect.fn('readUserByEmail')(function* (
  input: z.infer<typeof ReadUserByEmailInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .select({ id: userEmail.userId })
        .from(userEmail)
        .where(eq(userEmail.email, input.email))
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return rows.at(0)
})

const ReadLoginByEmailInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: 'メールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
  })
  .readonly()
  .meta({ description: 'メールアドレスからパスワードのログインを探すための入力' })

/**
 * メールアドレスから有効なユーザーとパスワードのハッシュを探す。GitHub や Google で登録した
 * ユーザーはパスワードの行が無いので見つからない。`user_totp` との LEFT JOIN で、2 段階認証が
 * 有効かどうかが分かる（行があることが「有効」を表す）。
 *
 * ```mermaid
 * erDiagram
 *   user_active ||--|| user_detail : "userId"
 *   user_active ||--o{ user_email : "userId"
 *   user_active ||--o| user_login_hashed_password : "userId"
 *   user_active ||--o| user_totp : "userId"
 *   user_active {
 *     string userId PK "行が必要。読む"
 *   }
 *   user_detail {
 *     string userId PK
 *     string name "読む"
 *   }
 *   user_email {
 *     string userId FK
 *     string email UK "= email"
 *   }
 *   user_login_hashed_password {
 *     string userId FK
 *     string loginHashedPassword "読む"
 *   }
 *   user_totp {
 *     string userId PK "行があれば 2 段階認証が有効"
 *   }
 * ```
 *
 * ```sql
 * SELECT user_active.userId, user_detail.name, user_email.email, user_login_hashed_password.loginHashedPassword, user_totp.userId
 * FROM user_email
 * INNER JOIN user_active ON user_active.userId = user_email.userId
 * INNER JOIN user_detail ON user_detail.userId = user_active.userId
 * INNER JOIN user_login_hashed_password ON user_login_hashed_password.userId = user_active.userId
 * LEFT JOIN user_totp ON user_totp.userId = user_active.userId
 * WHERE user_email.email = ?
 * LIMIT 1
 * ```
 *
 * @param input.email - メールアドレス（前後の空白を除き、小文字にしたもの）
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）とパスワードのハッシュ
 * （`hashedPassword`）。見つからなければ undefined。失敗すると DatabaseError
 */
export const readLoginByEmail = Effect.fn('readLoginByEmail')(function* (
  input: z.infer<typeof ReadLoginByEmailInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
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
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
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
  } as const
})

const CreateUserInput = z
  .object({
    name: z.string().brand<'NewUserName'>().meta({ description: '表示名', example: 'Taro Yamada' }),
    email: z.string().meta({
      description:
        '確認済みのメールアドレス。登録のリンクの仮登録のユーザー（`user_tmp`）から読んだもの',
      example: 'taro@example.com',
    }),
    hashedPassword: z.string().brand<'HashedPassword'>().meta({
      description: 'パスワードの bcrypt ハッシュ。平文のパスワードにはこのブランドが付かない',
      example: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
    }),
  })
  .readonly()
  .meta({ description: 'パスワードログインのユーザーを登録するための入力' })

/**
 * パスワードログインのユーザーを登録して、登録を終える。仮登録のユーザー（`user_tmp`）が本登録に
 * なる。親の `users` に 1 行、属性・状態・メールアドレス・認証情報の子テーブルに 1 行ずつ入れ、
 * そのアドレスの仮登録の行をすべて削除する。どのリンクも、もう使えない。1 トランザクション（D1 の
 * batch）。`id` はここで発行する cuid2。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_detail : "userId"
 *   users ||--o| user_active : "userId"
 *   users ||--o{ user_email : "userId"
 *   users ||--o| user_login_hashed_password : "userId"
 *   users {
 *     string id PK "新しい cuid2"
 *   }
 *   user_detail {
 *     string userId PK "新しいユーザー"
 *     string name "name"
 *   }
 *   user_active {
 *     string userId PK "新しいユーザー"
 *   }
 *   user_email {
 *     string userId FK "新しいユーザー"
 *     string email UK "email（登録済みなら UniqueConstraintError）"
 *   }
 *   user_login_hashed_password {
 *     string userId FK "新しいユーザー"
 *     string loginHashedPassword "hashedPassword"
 *   }
 *   user_tmp {
 *     string email "= email。削除"
 *   }
 * ```
 *
 * @param input.name - 表示名
 * @param input.email - 確認済みのメールアドレス。登録のリンクの仮登録のユーザーから読んだもの
 * @param input.hashedPassword - パスワードの bcrypt ハッシュ
 * @returns 登録したユーザー（`id` / `name` / `email` / `totpEnabled`）。同じアドレスが同時に
 * 登録されたら UniqueConstraintError、それ以外の失敗は DatabaseError
 */
export const createUser = Effect.fn('createUser')(function* (
  input: z.infer<typeof CreateUserInput>,
) {
  const id = createId()
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.insert(users).values({ id }),
        db.insert(userDetail).values({ userId: id, name: input.name }),
        db.insert(userActive).values({ userId: id }),
        db.insert(userEmail).values({ userId: id, email: input.email }),
        db
          .insert(userLoginHashedPassword)
          .values({ userId: id, loginHashedPassword: input.hashedPassword }),
        db.delete(userTmp).where(eq(userTmp.email, input.email)),
      ]),
    catch: (cause) =>
      cause instanceof Error && cause.message.includes('UNIQUE constraint failed')
        ? new UniqueConstraintError({ cause })
        : new DatabaseError({ cause }),
  })
  return { id, name: input.name, email: input.email, totpEnabled: false } as const
})

const ReadUserByIdInput = z
  .object({
    userId: z.string().meta({
      description: 'ユーザー ID。検証済みのトークンの `sub`、またはデータベースの行の持ち主',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
  })
  .readonly()
  .meta({ description: 'ID からユーザーを探すための入力' })

/**
 * ユーザー ID（トークンの `sub`、またはパスワード再設定の持ち主）から有効なユーザーを探す。
 * 退会したユーザーは見つからないので、持ち主が退会するとアクセストークンはすぐに使えなくなる。
 * `user_totp` との LEFT JOIN で、2 段階認証が有効かどうかが分かる。
 *
 * ```mermaid
 * erDiagram
 *   user_active ||--|| user_detail : "userId"
 *   user_active ||--o{ user_email : "userId"
 *   user_active ||--o| user_totp : "userId"
 *   user_active {
 *     string userId PK "= userId。行が必要"
 *   }
 *   user_detail {
 *     string userId PK
 *     string name "読む"
 *   }
 *   user_email {
 *     string userId FK
 *     string email UK "読む"
 *   }
 *   user_totp {
 *     string userId PK "行があれば 2 段階認証が有効"
 *   }
 * ```
 *
 * ```sql
 * SELECT user_active.userId, user_detail.name, user_email.email, user_totp.userId
 * FROM user_active
 * INNER JOIN user_detail ON user_detail.userId = user_active.userId
 * INNER JOIN user_email ON user_email.userId = user_active.userId
 * LEFT JOIN user_totp ON user_totp.userId = user_active.userId
 * WHERE user_active.userId = ?
 * LIMIT 1
 * ```
 *
 * @param input.userId - ユーザー ID
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined。
 * 失敗すると DatabaseError
 */
export const readUserById = Effect.fn('readUserById')(function* (
  input: z.infer<typeof ReadUserByIdInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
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
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  const row = rows.at(0)
  if (row === undefined) {
    return undefined
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    totpEnabled: row.totpUserId !== null,
  } as const
})

const ReadUserByGithubIdInput = z
  .object({
    githubId: z
      .string()
      .brand<'GithubId'>()
      .meta({ description: 'GitHub のユーザー ID（変わらない）', example: '583231' }),
  })
  .readonly()
  .meta({ description: 'GitHub のユーザー ID からユーザーを探すための入力' })

/**
 * GitHub のユーザー ID から有効なユーザーを探す。`user_totp` との LEFT JOIN で、2 段階認証が
 * 有効かどうかが分かる。
 *
 * ```mermaid
 * erDiagram
 *   user_active ||--|| user_detail : "userId"
 *   user_active ||--o| user_login_github : "userId"
 *   user_active ||--o{ user_email : "userId"
 *   user_active ||--o| user_totp : "userId"
 *   user_active {
 *     string userId PK "行が必要。読む"
 *   }
 *   user_detail {
 *     string userId PK
 *     string name "読む"
 *   }
 *   user_login_github {
 *     string userId FK
 *     string githubId UK "= githubId"
 *   }
 *   user_email {
 *     string userId FK
 *     string email UK "読む"
 *   }
 *   user_totp {
 *     string userId PK "行があれば 2 段階認証が有効"
 *   }
 * ```
 *
 * @param input.githubId - GitHub のユーザー ID（変わらない）
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined。
 * 失敗すると DatabaseError
 */
export const readUserByGithubId = Effect.fn('readUserByGithubId')(function* (
  input: z.infer<typeof ReadUserByGithubIdInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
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
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  const row = rows.at(0)
  if (row === undefined) {
    return undefined
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    totpEnabled: row.totpUserId !== null,
  } as const
})

const CreateGithubUserInput = z
  .object({
    name: z.string().meta({ description: '表示名', example: 'Octo Cat' }),
    email: z.string().brand<'Email'>().meta({
      description: 'GitHub が確認済みのメールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'octocat@github.com',
    }),
    githubId: z
      .string()
      .brand<'GithubId'>()
      .meta({ description: 'GitHub のユーザー ID（変わらない）', example: '583231' }),
  })
  .readonly()
  .meta({ description: 'GitHub ログインのユーザーを登録するための入力' })

/**
 * GitHub ログインのユーザーを登録する。親の `users` に 1 行、属性・状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れる。パスワードの行は作らない。5 つの挿入は 1 トランザクション（D1 の
 * batch）。`id` はここで発行する cuid2。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_detail : "userId"
 *   users ||--o| user_active : "userId"
 *   users ||--o{ user_email : "userId"
 *   users ||--o| user_login_github : "userId"
 *   users {
 *     string id PK "新しい cuid2"
 *   }
 *   user_detail {
 *     string userId PK "新しいユーザー"
 *     string name "name"
 *   }
 *   user_active {
 *     string userId PK "新しいユーザー"
 *   }
 *   user_email {
 *     string userId FK "新しいユーザー"
 *     string email UK "email（登録済みなら UniqueConstraintError）"
 *   }
 *   user_login_github {
 *     string userId FK "新しいユーザー"
 *     string githubId UK "githubId（登録済みなら UniqueConstraintError）"
 *   }
 * ```
 *
 * @param input.name - 表示名
 * @param input.email - GitHub が確認済みのメールアドレス（前後の空白を除き、小文字にしたもの）
 * @param input.githubId - GitHub のユーザー ID（変わらない）
 * @returns 登録したユーザー（`id` / `name` / `email` / `totpEnabled`）。アドレスか GitHub の
 * ユーザー ID が同時に登録されたら UniqueConstraintError、それ以外の失敗は DatabaseError
 */
export const createGithubUser = Effect.fn('createGithubUser')(function* (
  input: z.infer<typeof CreateGithubUserInput>,
) {
  const id = createId()
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.insert(users).values({ id }),
        db.insert(userDetail).values({ userId: id, name: input.name }),
        db.insert(userActive).values({ userId: id }),
        db.insert(userEmail).values({ userId: id, email: input.email }),
        db.insert(userLoginGithub).values({ userId: id, githubId: input.githubId }),
      ]),
    catch: (cause) =>
      cause instanceof Error && cause.message.includes('UNIQUE constraint failed')
        ? new UniqueConstraintError({ cause })
        : new DatabaseError({ cause }),
  })
  return { id, name: input.name, email: input.email, totpEnabled: false } as const
})

const ReadUserByGoogleSubInput = z
  .object({
    googleSub: z.string().brand<'GoogleSub'>().meta({
      description: 'Google のアカウント ID（`sub`。変わらない）',
      example: '110169484474386276334',
    }),
  })
  .readonly()
  .meta({ description: 'Google のアカウント ID からユーザーを探すための入力' })

/**
 * Google のアカウント ID から有効なユーザーを探す。`user_totp` との LEFT JOIN で、2 段階認証が
 * 有効かどうかが分かる。
 *
 * ```mermaid
 * erDiagram
 *   user_active ||--|| user_detail : "userId"
 *   user_active ||--o| user_login_google : "userId"
 *   user_active ||--o{ user_email : "userId"
 *   user_active ||--o| user_totp : "userId"
 *   user_active {
 *     string userId PK "行が必要。読む"
 *   }
 *   user_detail {
 *     string userId PK
 *     string name "読む"
 *   }
 *   user_login_google {
 *     string userId FK
 *     string googleSub UK "= googleSub"
 *   }
 *   user_email {
 *     string userId FK
 *     string email UK "読む"
 *   }
 *   user_totp {
 *     string userId PK "行があれば 2 段階認証が有効"
 *   }
 * ```
 *
 * @param input.googleSub - Google のアカウント ID（`sub`。変わらない）
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。見つからなければ undefined。
 * 失敗すると DatabaseError
 */
export const readUserByGoogleSub = Effect.fn('readUserByGoogleSub')(function* (
  input: z.infer<typeof ReadUserByGoogleSubInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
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
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  const row = rows.at(0)
  if (row === undefined) {
    return undefined
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    totpEnabled: row.totpUserId !== null,
  } as const
})

const CreateGoogleUserInput = z
  .object({
    name: z.string().meta({ description: '表示名', example: 'Taro Yamada' }),
    email: z.string().brand<'Email'>().meta({
      description: 'Google が確認済みのメールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
    googleSub: z.string().brand<'GoogleSub'>().meta({
      description: 'Google のアカウント ID（`sub`。変わらない）',
      example: '110169484474386276334',
    }),
  })
  .readonly()
  .meta({ description: 'Google ログインのユーザーを登録するための入力' })

/**
 * Google ログインのユーザーを登録する。親の `users` に 1 行、属性・状態・メールアドレス・認証情報の
 * 子テーブルに 1 行ずつ入れる。パスワードの行は作らない。5 つの挿入は 1 トランザクション（D1 の
 * batch）。`id` はここで発行する cuid2。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_detail : "userId"
 *   users ||--o| user_active : "userId"
 *   users ||--o{ user_email : "userId"
 *   users ||--o| user_login_google : "userId"
 *   users {
 *     string id PK "新しい cuid2"
 *   }
 *   user_detail {
 *     string userId PK "新しいユーザー"
 *     string name "name"
 *   }
 *   user_active {
 *     string userId PK "新しいユーザー"
 *   }
 *   user_email {
 *     string userId FK "新しいユーザー"
 *     string email UK "email（登録済みなら UniqueConstraintError）"
 *   }
 *   user_login_google {
 *     string userId FK "新しいユーザー"
 *     string googleSub UK "googleSub（登録済みなら UniqueConstraintError）"
 *   }
 * ```
 *
 * @param input.name - 表示名
 * @param input.email - Google が確認済みのメールアドレス（前後の空白を除き、小文字にしたもの）
 * @param input.googleSub - Google のアカウント ID（`sub`。変わらない）
 * @returns 登録したユーザー（`id` / `name` / `email` / `totpEnabled`）。アドレスか Google の
 * アカウント ID が同時に登録されたら UniqueConstraintError、それ以外の失敗は DatabaseError
 */
export const createGoogleUser = Effect.fn('createGoogleUser')(function* (
  input: z.infer<typeof CreateGoogleUserInput>,
) {
  const id = createId()
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.insert(users).values({ id }),
        db.insert(userDetail).values({ userId: id, name: input.name }),
        db.insert(userActive).values({ userId: id }),
        db.insert(userEmail).values({ userId: id, email: input.email }),
        db.insert(userLoginGoogle).values({ userId: id, googleSub: input.googleSub }),
      ]),
    catch: (cause) =>
      cause instanceof Error && cause.message.includes('UNIQUE constraint failed')
        ? new UniqueConstraintError({ cause })
        : new DatabaseError({ cause }),
  })
  return { id, name: input.name, email: input.email, totpEnabled: false } as const
})

const UpdatePasswordInput = z
  .object({
    userId: z.string().meta({
      description: 'パスワード再設定のリンクを使ったユーザーの ID',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
    hashedPassword: z.string().brand<'HashedPassword'>().meta({
      description: '新しいパスワードの bcrypt ハッシュ。平文のパスワードにはこのブランドが付かない',
      example: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
    }),
  })
  .readonly()
  .meta({ description: 'ユーザーのパスワードを置き換えるための入力' })

/**
 * 再設定のあと、ユーザーのパスワードを置き換える。認証情報の行は更新しない。古い行を削除し、新しい
 * 行を入れる。ユーザーのログインはすべて終わり（古いパスワードを知っていた人もログアウトになる）、
 * 残りの再設定のリンクも使えなくなる。1 トランザクション（D1 の batch）。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_login_hashed_password : "userId"
 *   users ||--o{ user_refresh_token_family : "userId"
 *   users ||--o{ user_password_reset : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_login_hashed_password {
 *     string userId FK "古い行を削除し、新しい行を挿入"
 *     string loginHashedPassword "hashedPassword"
 *   }
 *   user_refresh_token_family {
 *     string userId FK "削除（トークンも一緒に消える）"
 *   }
 *   user_password_reset {
 *     string userId FK "削除"
 *   }
 * ```
 *
 * @param input.userId - パスワード再設定のリンクを使ったユーザーの ID
 * @param input.hashedPassword - 新しいパスワードの bcrypt ハッシュ
 * @returns なし。失敗すると DatabaseError
 */
export const updatePassword = Effect.fn('updatePassword')(function* (
  input: z.infer<typeof UpdatePasswordInput>,
) {
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.delete(userLoginHashedPassword).where(eq(userLoginHashedPassword.userId, input.userId)),
        db
          .insert(userLoginHashedPassword)
          .values({ userId: input.userId, loginHashedPassword: input.hashedPassword }),
        db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.userId, input.userId)),
        db.delete(userPasswordReset).where(eq(userPasswordReset.userId, input.userId)),
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
})

const LeaveUserInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
  })
  .readonly()
  .meta({ description: 'ユーザーを退会させるための入力' })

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
 * ```mermaid
 * erDiagram
 *   users ||--o| user_active : "userId"
 *   users ||--o| user_leave : "userId"
 *   users ||--o{ user_refresh_token_family : "userId"
 *   users ||--o{ user_email : "userId"
 *   users ||--o| user_login_github : "userId"
 *   users ||--o| user_login_google : "userId"
 *   users {
 *     string id PK "= userId。日次の処理が消すまで残す"
 *   }
 *   user_active {
 *     string userId PK "削除"
 *   }
 *   user_leave {
 *     string userId PK "挿入"
 *   }
 *   user_refresh_token_family {
 *     string userId FK "削除（トークンも一緒に消える）"
 *   }
 *   user_email {
 *     string userId FK "削除"
 *   }
 *   user_login_github {
 *     string userId FK "削除"
 *   }
 *   user_login_google {
 *     string userId FK "削除"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @returns なし。失敗すると DatabaseError
 */
export const leaveUser = Effect.fn('leaveUser')(function* (input: z.infer<typeof LeaveUserInput>) {
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.delete(userActive).where(eq(userActive.userId, input.userId)),
        db.insert(userLeave).values({ userId: input.userId }).onConflictDoNothing(),
        db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.userId, input.userId)),
        db.delete(userEmail).where(eq(userEmail.userId, input.userId)),
        db.delete(userLoginGithub).where(eq(userLoginGithub.userId, input.userId)),
        db.delete(userLoginGoogle).where(eq(userLoginGoogle.userId, input.userId)),
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
})
