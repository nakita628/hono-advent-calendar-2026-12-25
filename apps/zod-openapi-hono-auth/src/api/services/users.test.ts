import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, UniqueConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import {
  userActive,
  userDetail,
  userLeave,
  userLoginHashedPassword,
  userPasswordReset,
  userRefreshTokenFamily,
  users,
  userTmp,
  userTotp,
  userTotpRecoveryCode,
} from '@/db'

import { createPasswordReset } from './passwordResets'
import { createRefreshTokenFamily } from './refreshTokens'
import {
  createGithubUser,
  createGoogleUser,
  createUser,
  leaveUser,
  readLoginByEmail,
  readUserByEmail,
  readUserByGithubId,
  readUserByGoogleSub,
  readUserById,
  updatePassword,
} from './users'
import { createUserTmp } from './userTmps'
import { createTotp, createTotpTmp } from './userTotps'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const LATER = new Date('2026-12-02T00:00:00.000Z')

const taro = { name: 'Taro', email: 'taro@example.com', hashedPassword: '$2b$10$hash' }

/** 指定した種類のクエリをすべて失敗させる。データベースに繋がらない状態を再現する。 */
function breakDatabase(method: 'select' | 'batch') {
  vi.spyOn(db, method).mockImplementation(() => {
    throw new Error('D1 is down')
  })
}

/** 2 段階認証を有効にする。秘密、受け付けた時間ステップ、リカバリーコードが入る。 */
async function enableTotp(userId: string) {
  await createTotp({
    userId,
    encryptedSecret: 'encrypted-secret',
    counter: 59_000_000,
    recoveryCodes: [`${userId}-recovery-1`, `${userId}-recovery-2`],
    now: NOW,
  })
}

describe('createUser', () => {
  test('パスワードログインのユーザーを登録する。2 段階認証は無効', async () => {
    const user = await createUser(taro)
    expect(user).toStrictEqual({
      id: expect.any(String),
      name: 'Taro',
      email: 'taro@example.com',
      totpEnabled: false,
    })
    await expect(readLoginByEmail({ email: taro.email })).resolves.toStrictEqual({
      ...user,
      hashedPassword: taro.hashedPassword,
    })
  })

  test('そのアドレスの仮登録のユーザーをすべて削除し、ほかのアドレスのものは残す', async () => {
    await createUserTmp({ email: taro.email, now: NOW, expiresAt: LATER })
    await createUserTmp({ email: taro.email, now: NOW, expiresAt: LATER })
    await createUserTmp({ email: 'hanako@example.com', now: NOW, expiresAt: LATER })
    await createUser(taro)
    await expect(db.select({ email: userTmp.email }).from(userTmp)).resolves.toStrictEqual([
      { email: 'hanako@example.com' },
    ])
  })

  test('登録済みのメールアドレスは UniqueConstraintError になり、何も追加されない', async () => {
    await createUser(taro)
    await expect(createUser({ ...taro, name: 'Other' })).rejects.toBeInstanceOf(
      UniqueConstraintError,
    )
    await expect(db.select().from(users)).resolves.toHaveLength(1)
  })

  test('登録に失敗したら、仮登録のユーザーは残る（1 トランザクション）', async () => {
    await createGithubUser({ name: 'Octo', email: taro.email, githubId: '1' })
    await createUserTmp({ email: taro.email, now: NOW, expiresAt: LATER })
    await expect(createUser(taro)).rejects.toBeInstanceOf(UniqueConstraintError)
    await expect(db.select().from(userTmp)).resolves.toHaveLength(1)
  })

  test('それ以外の失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('batch')
    const error = await createUser(taro).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })
})

describe('readUserByEmail', () => {
  test('登録済みのアドレスのユーザーを見つける', async () => {
    const user = await createUser(taro)
    await expect(readUserByEmail({ email: taro.email })).resolves.toStrictEqual({ id: user.id })
  })

  test('知らないアドレスは undefined', async () => {
    await expect(readUserByEmail({ email: 'nobody@example.com' })).resolves.toBeUndefined()
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readUserByEmail({ email: taro.email })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('readLoginByEmail', () => {
  test('知らないアドレスは undefined', async () => {
    await expect(readLoginByEmail({ email: 'nobody@example.com' })).resolves.toBeUndefined()
  })

  test('2 段階認証を有効にしたユーザーは totpEnabled が true になる', async () => {
    const user = await createUser(taro)
    await enableTotp(user.id)
    await expect(readLoginByEmail({ email: taro.email })).resolves.toStrictEqual({
      ...user,
      hashedPassword: taro.hashedPassword,
      totpEnabled: true,
    })
  })

  test('外部ログインのユーザーはパスワードが無いので見つからない', async () => {
    await createGithubUser({ name: 'Octo', email: 'octo@example.com', githubId: '1' })
    await expect(readLoginByEmail({ email: 'octo@example.com' })).resolves.toBeUndefined()
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readLoginByEmail({ email: taro.email })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('readUserById', () => {
  test('有効なユーザーを見つける', async () => {
    const user = await createUser(taro)
    await expect(readUserById({ userId: user.id })).resolves.toStrictEqual(user)
  })

  test('2 段階認証を有効にしたユーザーは totpEnabled が true になる', async () => {
    const user = await createUser(taro)
    await enableTotp(user.id)
    await expect(readUserById({ userId: user.id })).resolves.toStrictEqual({
      ...user,
      totpEnabled: true,
    })
  })

  test('設定の途中（まだコードで確かめていない）なら totpEnabled は false のまま', async () => {
    const user = await createUser(taro)
    await createTotpTmp({
      userId: user.id,
      encryptedSecret: 'encrypted-secret',
      now: NOW,
      expiresAt: LATER,
    })
    await expect(readUserById({ userId: user.id })).resolves.toStrictEqual(user)
  })

  test('知らない ID は undefined', async () => {
    await expect(readUserById({ userId: 'unknown' })).resolves.toBeUndefined()
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readUserById({ userId: 'unknown' })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('createGithubUser / readUserByGithubId', () => {
  const octo = { name: 'Octo', email: 'octo@example.com', githubId: '583231' }

  test('ユーザーを登録し、GitHub のユーザー ID で見つけられる。2 段階認証は無効', async () => {
    const user = await createGithubUser(octo)
    expect(user).toStrictEqual({
      id: expect.any(String),
      name: 'Octo',
      email: 'octo@example.com',
      totpEnabled: false,
    })
    await expect(readUserByGithubId({ githubId: octo.githubId })).resolves.toStrictEqual(user)
  })

  test('2 段階認証を有効にしたユーザーは totpEnabled が true になる', async () => {
    const user = await createGithubUser(octo)
    await enableTotp(user.id)
    await expect(readUserByGithubId({ githubId: octo.githubId })).resolves.toStrictEqual({
      ...user,
      totpEnabled: true,
    })
  })

  test('知らない GitHub のユーザー ID は undefined', async () => {
    await expect(readUserByGithubId({ githubId: 'unknown' })).resolves.toBeUndefined()
  })

  test('登録済みの GitHub のユーザー ID は UniqueConstraintError になる', async () => {
    await createGithubUser(octo)
    await expect(createGithubUser({ ...octo, email: 'other@example.com' })).rejects.toBeInstanceOf(
      UniqueConstraintError,
    )
  })

  test('登録済みのメールアドレスは UniqueConstraintError になる', async () => {
    await createUser({ ...taro, email: octo.email })
    await expect(createGithubUser(octo)).rejects.toBeInstanceOf(UniqueConstraintError)
  })

  test('それ以外の失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(createGithubUser(octo)).rejects.toBeInstanceOf(DatabaseError)
  })

  test('読み取りの失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readUserByGithubId({ githubId: octo.githubId })).rejects.toBeInstanceOf(
      DatabaseError,
    )
  })
})

describe('createGoogleUser / readUserByGoogleSub', () => {
  const hanako = { name: 'Hanako', email: 'hanako@example.com', googleSub: '110169484474386276334' }

  test('ユーザーを登録し、Google のアカウント ID で見つけられる。2 段階認証は無効', async () => {
    const user = await createGoogleUser(hanako)
    expect(user).toStrictEqual({
      id: expect.any(String),
      name: 'Hanako',
      email: 'hanako@example.com',
      totpEnabled: false,
    })
    await expect(readUserByGoogleSub({ googleSub: hanako.googleSub })).resolves.toStrictEqual(user)
  })

  test('2 段階認証を有効にしたユーザーは totpEnabled が true になる', async () => {
    const user = await createGoogleUser(hanako)
    await enableTotp(user.id)
    await expect(readUserByGoogleSub({ googleSub: hanako.googleSub })).resolves.toStrictEqual({
      ...user,
      totpEnabled: true,
    })
  })

  test('知らない Google のアカウント ID は undefined', async () => {
    await expect(readUserByGoogleSub({ googleSub: 'unknown' })).resolves.toBeUndefined()
  })

  test('登録済みの Google のアカウント ID は UniqueConstraintError になる', async () => {
    await createGoogleUser(hanako)
    await expect(
      createGoogleUser({ ...hanako, email: 'other@example.com' }),
    ).rejects.toBeInstanceOf(UniqueConstraintError)
  })

  test('それ以外の失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(createGoogleUser(hanako)).rejects.toBeInstanceOf(DatabaseError)
  })

  test('読み取りの失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readUserByGoogleSub({ googleSub: hanako.googleSub })).rejects.toBeInstanceOf(
      DatabaseError,
    )
  })
})

describe('updatePassword', () => {
  /** ログイン（リフレッシュトークンの系列）を 1 つ始める。 */
  async function login(userId: string) {
    await createRefreshTokenFamily({
      userId,
      now: NOW,
      familyExpiresAt: LATER,
      expiresAt: LATER,
      userAgent: undefined,
    })
  }

  test('パスワードのハッシュを置き換える。行は 1 つのまま', async () => {
    const user = await createUser(taro)
    await updatePassword({ userId: user.id, hashedPassword: '$2b$10$new' })
    await expect(readLoginByEmail({ email: taro.email })).resolves.toStrictEqual({
      ...user,
      hashedPassword: '$2b$10$new',
    })
  })

  test('そのユーザーのログインをすべて終わらせ、ほかのユーザーのログインは残す', async () => {
    const user = await createUser(taro)
    const other = await createUser({ ...taro, email: 'hanako@example.com' })
    await login(user.id)
    await login(user.id)
    await login(other.id)
    await updatePassword({ userId: user.id, hashedPassword: '$2b$10$new' })
    await expect(
      db.select({ userId: userRefreshTokenFamily.userId }).from(userRefreshTokenFamily),
    ).resolves.toStrictEqual([{ userId: other.id }])
  })

  test('そのユーザーの残りの再設定のリンクを削除し、ほかのユーザーのリンクは残す', async () => {
    const user = await createUser(taro)
    const other = await createUser({ ...taro, email: 'hanako@example.com' })
    await createPasswordReset({ userId: user.id, now: NOW, expiresAt: LATER })
    await createPasswordReset({ userId: user.id, now: NOW, expiresAt: LATER })
    await createPasswordReset({ userId: other.id, now: NOW, expiresAt: LATER })
    await updatePassword({ userId: user.id, hashedPassword: '$2b$10$new' })
    await expect(
      db.select({ userId: userPasswordReset.userId }).from(userPasswordReset),
    ).resolves.toStrictEqual([{ userId: other.id }])
  })

  test('2 段階認証には触らない', async () => {
    const user = await createUser(taro)
    await enableTotp(user.id)
    await updatePassword({ userId: user.id, hashedPassword: '$2b$10$new' })
    await expect(readUserById({ userId: user.id })).resolves.toStrictEqual({
      ...user,
      totpEnabled: true,
    })
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(2)
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(
      updatePassword({ userId: 'unknown', hashedPassword: '$2b$10$new' }),
    ).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('leaveUser', () => {
  test('どのキーでもユーザーが見つからなくなり、メールアドレスはまた使える', async () => {
    const user = await createUser(taro)
    const octo = await createGithubUser({ name: 'Octo', email: 'octo@example.com', githubId: '1' })
    const hanako = await createGoogleUser({ name: 'H', email: 'h@example.com', googleSub: '2' })
    await leaveUser({ userId: user.id })
    await leaveUser({ userId: octo.id })
    await leaveUser({ userId: hanako.id })
    await expect(readUserById({ userId: user.id })).resolves.toBeUndefined()
    await expect(readLoginByEmail({ email: taro.email })).resolves.toBeUndefined()
    await expect(readUserByEmail({ email: taro.email })).resolves.toBeUndefined()
    await expect(readUserByGithubId({ githubId: '1' })).resolves.toBeUndefined()
    await expect(readUserByGoogleSub({ googleSub: '2' })).resolves.toBeUndefined()
  })

  test('users の行は残り、行が user_active から user_leave へ移る', async () => {
    const user = await createUser(taro)
    await leaveUser({ userId: user.id })
    await expect(db.select({ id: users.id }).from(users)).resolves.toStrictEqual([{ id: user.id }])
    await expect(db.select().from(userActive)).resolves.toStrictEqual([])
    await expect(db.select({ userId: userLeave.userId }).from(userLeave)).resolves.toStrictEqual([
      { userId: user.id },
    ])
  })

  test('そのユーザーのログインをすべて終わらせ、ほかのユーザーのログインは残す', async () => {
    const user = await createUser(taro)
    const other = await createUser({ ...taro, email: 'hanako@example.com' })
    const login = { now: NOW, familyExpiresAt: LATER, expiresAt: LATER }
    await createRefreshTokenFamily({ userId: user.id, ...login, userAgent: undefined })
    await createRefreshTokenFamily({ userId: user.id, ...login, userAgent: undefined })
    await createRefreshTokenFamily({ userId: other.id, ...login, userAgent: undefined })
    await leaveUser({ userId: user.id })
    await expect(
      db.select({ userId: userRefreshTokenFamily.userId }).from(userRefreshTokenFamily),
    ).resolves.toStrictEqual([{ userId: other.id }])
  })

  test('同じアドレスと、同じ GitHub / Google のアカウントで、すぐに登録し直せる', async () => {
    const user = await createUser(taro)
    const octo = await createGithubUser({ name: 'Octo', email: 'octo@example.com', githubId: '1' })
    const hanako = await createGoogleUser({ name: 'H', email: 'h@example.com', googleSub: '2' })
    await leaveUser({ userId: user.id })
    await leaveUser({ userId: octo.id })
    await leaveUser({ userId: hanako.id })
    await expect(createUser(taro)).resolves.toMatchObject({ email: taro.email })
    await expect(
      createGithubUser({ name: 'Octo', email: 'octo@example.com', githubId: '1' }),
    ).resolves.toMatchObject({ email: 'octo@example.com' })
    await expect(
      createGoogleUser({ name: 'H', email: 'h@example.com', googleSub: '2' }),
    ).resolves.toMatchObject({ email: 'h@example.com' })
  })

  test('名前・パスワード・2 段階認証は、日次の処理が消すまで残る', async () => {
    const user = await createUser(taro)
    await enableTotp(user.id)
    await leaveUser({ userId: user.id })
    await expect(db.select().from(userDetail)).resolves.toHaveLength(1)
    await expect(db.select().from(userLoginHashedPassword)).resolves.toHaveLength(1)
    await expect(db.select().from(userTotp)).resolves.toHaveLength(1)
  })

  test('2 回退会しても、2 回目は何もしない', async () => {
    const user = await createUser(taro)
    await leaveUser({ userId: user.id })
    await expect(leaveUser({ userId: user.id })).resolves.toBeUndefined()
    await expect(db.select().from(userLeave)).resolves.toHaveLength(1)
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(leaveUser({ userId: 'unknown' })).rejects.toBeInstanceOf(DatabaseError)
  })
})
