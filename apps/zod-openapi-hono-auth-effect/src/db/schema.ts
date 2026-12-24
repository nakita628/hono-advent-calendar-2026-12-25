import {
  customType,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { defineRelations } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'

const utcDateTime = customType<{ data: Date; driverData: string | number }>({
  dataType: () => 'datetime',
  toDriver: (value) => value.toISOString().replace('Z', '+00:00'),
  fromDriver: (value) => {
    if (typeof value === 'number' || /^-?\d+$/u.test(value)) return new Date(Number(value))
    const iso = value.replace(' ', 'T').replace(/ (?=[+-]\d\d:?\d\d$)/u, '')
    return new Date(/T[\d:.]+$/u.test(iso) ? `${iso}Z` : iso)
  },
})

const utcNow = (() => {
  let now: Date | undefined
  return () => {
    if (now === undefined) {
      now = new Date()
      queueMicrotask(() => {
        now = undefined
      })
    }
    return now
  }
})()

/**
 * ユーザー。すべてのユーザーが属する親テーブル。持つのは ID だけで、行は追加するだけ。更新は
 * しない。属性・状態・ログイン方法は、それぞれの子テーブルに分ける。
 */
export const users = sqliteTable(
  'users',
  {
    /** ユーザー ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** 登録した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [primaryKey({ columns: [table.id] })],
)

/**
 * ユーザーの属性。users に列を足したくなったら、ここに足す。有効なユーザーを読むときは、
 * user_active とここを JOIN する（どちらも主キーがユーザー ID なので、1 対 1）。
 */
export const userDetail = sqliteTable(
  'user_detail',
  {
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** 表示名 */
    name: text('name').notNull(),
    /** 属性を登録した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.userId] }),
    foreignKey({
      name: 'user_detail_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * 仮登録のユーザー。リンクをメールで送ったが、まだ登録を終えていないメールアドレス。状態は
 * フラグではなく行で表す。登録を終えると users と user_active に移り、アドレスを確かめる前に
 * users へ書くことはない。1 つのアドレスが複数の行を持てる（送ったメールごとに 1 行）。どの
 * リンクも期限まで使え、期限の切れた行は日次の処理が消す。
 */
export const userTmp = sqliteTable(
  'user_tmp',
  {
    /** 仮登録 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** 確かめるメールアドレス（小文字で保存する） */
    email: text('email').notNull(),
    /** メールのリンクに入れたトークンの SHA-256 ハッシュ。トークンそのものはメールの中にしか無い。 */
    tokenHash: text('tokenHash').notNull(),
    /** リンクの有効期限 */
    expiresAt: utcDateTime('expiresAt').notNull(),
    /** メールを頼まれた日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_tmp_tokenHash_key').on(table.tokenHash),
    index('user_tmp_email_idx').on(table.email),
  ],
)

/** ユーザーのメールアドレス。ログイン方法とは分けて持つ。 */
export const userEmail = sqliteTable(
  'user_email',
  {
    /** メールアドレス ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** メールアドレス（小文字で保存する） */
    email: text('email').notNull(),
    /** メールアドレスを登録した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_email_email_key').on(table.email),
    index('user_email_userId_idx').on(table.userId),
    foreignKey({
      name: 'user_email_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/** パスワードログインの認証情報。ログイン方法ごとにテーブルを分ける。 */
export const userLoginHashedPassword = sqliteTable(
  'user_login_hashed_password',
  {
    /** 認証情報 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID（ユーザーごとに 1 行） */
    userId: text('userId').notNull(),
    /** ハッシュ化したパスワード（アルゴリズム・コスト・ソルトを含む） */
    loginHashedPassword: text('loginHashedPassword').notNull(),
    /** 認証情報を登録した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_login_hashed_password_userId_key').on(table.userId),
    foreignKey({
      name: 'user_login_hashed_password_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/** GitHub ログインの認証情報。ログイン方法ごとにテーブルを分ける。 */
export const userLoginGithub = sqliteTable(
  'user_login_github',
  {
    /** 認証情報 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID（ユーザーごとに 1 行） */
    userId: text('userId').notNull(),
    /** GitHub のユーザー ID（変わることのない数値。文字列で持つ） */
    githubId: text('githubId').notNull(),
    /** 認証情報を登録した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_login_github_userId_key').on(table.userId),
    uniqueIndex('user_login_github_githubId_key').on(table.githubId),
    foreignKey({
      name: 'user_login_github_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/** Google ログインの認証情報。ログイン方法ごとにテーブルを分ける。 */
export const userLoginGoogle = sqliteTable(
  'user_login_google',
  {
    /** 認証情報 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID（ユーザーごとに 1 行） */
    userId: text('userId').notNull(),
    /** Google のアカウント ID（OpenID Connect の `sub`。変わることがない） */
    googleSub: text('googleSub').notNull(),
    /** 認証情報を登録した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_login_google_userId_key').on(table.userId),
    uniqueIndex('user_login_google_googleSub_key').on(table.googleSub),
    foreignKey({
      name: 'user_login_google_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * 有効なユーザー（退会していないユーザー）。状態はフラグではなく行で表す。ユーザーを読むときは
 * ここから始めるので、退会したユーザーを除く条件を書き忘れることがない。
 */
export const userActive = sqliteTable(
  'user_active',
  {
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** 有効になった日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.userId] }),
    foreignKey({
      name: 'user_active_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * 退会したユーザー。退会すると、行が user_active からここへ移る。日次の処理がここを見て、users の
 * 行を消す。属性・認証情報などの子の行も、一緒に消える（ON DELETE CASCADE）。
 */
export const userLeave = sqliteTable(
  'user_leave',
  {
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** 退会した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.userId] }),
    foreignKey({
      name: 'user_leave_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * リフレッシュトークンの系列。ログインごとに 1 行で、ログアウトか再利用の検知で消す。期限の
 * 切れた行は日次の処理が消す。持ち主に見せるログイン中の端末の 1 台でもある。
 */
export const userRefreshTokenFamily = sqliteTable(
  'user_refresh_token_family',
  {
    /** 系列 ID（サーバーが発行する cuid2）。アクセストークンとリフレッシュトークン（JWT）の `sid`。 */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /**
     * ログインしたときの User-Agent（先頭の 512 文字）。持ち主が端末を見分けるために使う。
     * 送ってこなければ null。
     */
    userAgent: text('userAgent'),
    /** 系列の有効期限（ログインから数えた絶対的な期限。ローテーションでは延びない） */
    expiresAt: utcDateTime('expiresAt').notNull(),
    /** ログインした日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index('user_refresh_token_family_userId_idx').on(table.userId),
    foreignKey({
      name: 'user_refresh_token_family_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * リフレッシュトークン。更新のたびに同じ系列の次の行を追加し（ローテーション）、置き換えた
 * トークンより古い行を消す。系列には現在のトークンと 1 つ前のトークンが残る。行は更新しない。
 * トークンそのものは保存しない。トークンは JWT で、`jti` が行の ID であり、正しさは署名が
 * 証明する。
 */
export const userRefreshToken = sqliteTable(
  'user_refresh_token',
  {
    /** トークン ID（サーバーが発行する cuid2）。リフレッシュトークン（JWT）の `jti`。 */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** 系列 ID */
    familyId: text('familyId').notNull(),
    /**
     * このトークンが置き換えたトークンの ID（ログインの最初のトークンは null）。自分を指す行が
     * あるトークンは使用済み。一意なので、1 つのトークンは 1 回しか置き換えられない。同時に届いた
     * 2 つの更新は、片方が次のトークンを追加し、もう片方は同じトークンを受け取る。指す先の行が
     * 後で消されるので、外部キーにはしない。
     */
    previousTokenId: text('previousTokenId'),
    /** トークンの有効期限（使われないまま置かれた場合） */
    expiresAt: utcDateTime('expiresAt').notNull(),
    /** トークンを発行した日時（置き換えたトークンが使われた日時） */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_refresh_token_previousTokenId_key').on(table.previousTokenId),
    index('user_refresh_token_familyId_idx').on(table.familyId),
    foreignKey({
      name: 'user_refresh_token_familyId_fkey',
      columns: [table.familyId],
      foreignColumns: [userRefreshTokenFamily.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * 頼まれて、まだ使われていないパスワードの再設定。リンクを使うと行を消すので、リンクが使えるのは
 * 1 回だけ。期限の切れた行は日次の処理が消す。
 */
export const userPasswordReset = sqliteTable(
  'user_password_reset',
  {
    /** 再設定 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** メールのリンクに入れたトークンの SHA-256 ハッシュ。トークンそのものはメールの中にしか無い。 */
    tokenHash: text('tokenHash').notNull(),
    /** リンクの有効期限 */
    expiresAt: utcDateTime('expiresAt').notNull(),
    /** 再設定を頼まれた日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_password_reset_tokenHash_key').on(table.tokenHash),
    index('user_password_reset_userId_idx').on(table.userId),
    foreignKey({
      name: 'user_password_reset_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * まだ確かめていない設定の TOTP の秘密。コードで確かめると user_totp へ移る。期限の切れた行は
 * 日次の処理が消す。
 */
export const userTotpTmp = sqliteTable(
  'user_totp_tmp',
  {
    /** ユーザー ID（ユーザーごとに設定は 1 つ） */
    userId: text('userId').notNull(),
    /** 暗号化した TOTP の秘密（`sub` がユーザー ID の JWE） */
    encryptedSecret: text('encryptedSecret').notNull(),
    /** 設定の有効期限 */
    expiresAt: utcDateTime('expiresAt').notNull(),
    /** 設定を始めた日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.userId] }),
    foreignKey({
      name: 'user_totp_tmp_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/** 確かめ終えた TOTP の秘密。状態はフラグではなく行で表す。行がある間、2 段階認証は有効。 */
export const userTotp = sqliteTable(
  'user_totp',
  {
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** 暗号化した TOTP の秘密（`sub` がユーザー ID の JWE） */
    encryptedSecret: text('encryptedSecret').notNull(),
    /** 2 段階認証を有効にした日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.userId] }),
    foreignKey({
      name: 'user_totp_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * 受け付けた TOTP のコード。時間ステップで持つ。コードが使えるのは 1 回だけ。同じ時間ステップは
 * 2 回入れられず、それより前の時間ステップのコードは断る。コードを受け付けるたびに、20 ステップ
 * （10 分）より前の行を消す。
 */
export const userTotpUse = sqliteTable(
  'user_totp_use',
  {
    /** 使用 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** 受け付けたコードの時間ステップ（Unix 時間を 30 秒で割ったもの） */
    counter: integer('counter').notNull(),
    /** コードを受け付けた日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_totp_use_userId_counter_key').on(table.userId, table.counter),
    foreignKey({
      name: 'user_totp_use_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * 2 段階目で間違えたコード。15 分のうちに 5 行たまると、いちばん古い行が 15 分たつまで、その
 * ユーザーの 2 段階目をロックする。正しいコードが行を消す。
 */
export const userTotpFailure = sqliteTable(
  'user_totp_failure',
  {
    /** 失敗 ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** 間違ったコードが入力された日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index('user_totp_failure_userId_idx').on(table.userId),
    foreignKey({
      name: 'user_totp_failure_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

/**
 * まだ使われていないリカバリーコード。認証アプリを失くしたユーザーがログインするためのもの。
 * コードを使うと行を消すので、コードが使えるのは 1 回だけ。
 */
export const userTotpRecoveryCode = sqliteTable(
  'user_totp_recovery_code',
  {
    /** リカバリーコード ID（サーバーが発行する cuid2） */
    id: text('id')
      .notNull()
      .$defaultFn(() => createId()),
    /** ユーザー ID */
    userId: text('userId').notNull(),
    /** コードの SHA-256 ハッシュ。コードそのものは、発行したときに 1 回だけ見せる。 */
    codeHash: text('codeHash').notNull(),
    /** コードを発行した日時 */
    createdAt: utcDateTime('createdAt').notNull().$defaultFn(utcNow),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex('user_totp_recovery_code_codeHash_key').on(table.codeHash),
    index('user_totp_recovery_code_userId_idx').on(table.userId),
    foreignKey({
      name: 'user_totp_recovery_code_userId_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

export const relations = defineRelations(
  {
    users,
    userDetail,
    userTmp,
    userEmail,
    userLoginHashedPassword,
    userLoginGithub,
    userLoginGoogle,
    userActive,
    userLeave,
    userRefreshTokenFamily,
    userRefreshToken,
    userPasswordReset,
    userTotpTmp,
    userTotp,
    userTotpUse,
    userTotpFailure,
    userTotpRecoveryCode,
  },
  (r) => ({
    users: {
      detail: r.one.userDetail({ from: r.users.id, to: r.userDetail.userId }),
      emails: r.many.userEmail(),
      loginHashedPassword: r.one.userLoginHashedPassword({
        from: r.users.id,
        to: r.userLoginHashedPassword.userId,
      }),
      loginGithub: r.one.userLoginGithub({ from: r.users.id, to: r.userLoginGithub.userId }),
      loginGoogle: r.one.userLoginGoogle({ from: r.users.id, to: r.userLoginGoogle.userId }),
      active: r.one.userActive({ from: r.users.id, to: r.userActive.userId }),
      leave: r.one.userLeave({ from: r.users.id, to: r.userLeave.userId }),
      refreshTokenFamilies: r.many.userRefreshTokenFamily(),
      passwordResets: r.many.userPasswordReset(),
      totpTmp: r.one.userTotpTmp({ from: r.users.id, to: r.userTotpTmp.userId }),
      totp: r.one.userTotp({ from: r.users.id, to: r.userTotp.userId }),
      totpUses: r.many.userTotpUse(),
      totpFailures: r.many.userTotpFailure(),
      totpRecoveryCodes: r.many.userTotpRecoveryCode(),
    },
    userDetail: {
      user: r.one.users({ from: r.userDetail.userId, to: r.users.id, optional: false }),
    },
    userEmail: { user: r.one.users({ from: r.userEmail.userId, to: r.users.id, optional: false }) },
    userLoginHashedPassword: {
      user: r.one.users({
        from: r.userLoginHashedPassword.userId,
        to: r.users.id,
        optional: false,
      }),
    },
    userLoginGithub: {
      user: r.one.users({ from: r.userLoginGithub.userId, to: r.users.id, optional: false }),
    },
    userLoginGoogle: {
      user: r.one.users({ from: r.userLoginGoogle.userId, to: r.users.id, optional: false }),
    },
    userActive: {
      user: r.one.users({ from: r.userActive.userId, to: r.users.id, optional: false }),
    },
    userLeave: { user: r.one.users({ from: r.userLeave.userId, to: r.users.id, optional: false }) },
    userRefreshTokenFamily: {
      user: r.one.users({ from: r.userRefreshTokenFamily.userId, to: r.users.id, optional: false }),
      tokens: r.many.userRefreshToken(),
    },
    userRefreshToken: {
      family: r.one.userRefreshTokenFamily({
        from: r.userRefreshToken.familyId,
        to: r.userRefreshTokenFamily.id,
        optional: false,
      }),
    },
    userPasswordReset: {
      user: r.one.users({ from: r.userPasswordReset.userId, to: r.users.id, optional: false }),
    },
    userTotpTmp: {
      user: r.one.users({ from: r.userTotpTmp.userId, to: r.users.id, optional: false }),
    },
    userTotp: { user: r.one.users({ from: r.userTotp.userId, to: r.users.id, optional: false }) },
    userTotpUse: {
      user: r.one.users({ from: r.userTotpUse.userId, to: r.users.id, optional: false }),
    },
    userTotpFailure: {
      user: r.one.users({ from: r.userTotpFailure.userId, to: r.users.id, optional: false }),
    },
    userTotpRecoveryCode: {
      user: r.one.users({ from: r.userTotpRecoveryCode.userId, to: r.users.id, optional: false }),
    },
  }),
)
