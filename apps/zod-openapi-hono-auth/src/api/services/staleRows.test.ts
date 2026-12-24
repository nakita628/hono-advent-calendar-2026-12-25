import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import {
  userDetail,
  userLeave,
  userLoginHashedPassword,
  userPasswordReset,
  userRefreshToken,
  userRefreshTokenFamily,
  users,
  userTmp,
  userTotp,
  userTotpFailure,
  userTotpRecoveryCode,
  userTotpTmp,
  userTotpUse,
} from '@/db'

import { createPasswordReset } from './passwordResets'
import { createRefreshTokenFamily } from './refreshTokens'
import { deleteStaleRows } from './staleRows'
import { createUser, leaveUser, readUserById } from './users'
import { createUserTmp } from './userTmps'
import { createTotp, createTotpFailure, createTotpTmp } from './userTotps'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const EARLIER = new Date('2026-11-30T00:00:00.000Z')
const LATER = new Date('2026-12-01T00:00:00.001Z')

const taro = { name: 'Taro', email: 'taro@example.com', hashedPassword: '$2b$10$hash' }

/** すべての子テーブルに行を持つユーザーを登録する。期限はどれもまだ先。 */
async function register(email: string) {
  const user = await createUser({ ...taro, email })
  const pending = { userId: user.id, now: NOW, expiresAt: LATER }
  await createTotp({
    userId: user.id,
    encryptedSecret: 'encrypted-secret',
    counter: 59_000_000,
    recoveryCodes: [`${user.id}-recovery`],
    now: NOW,
  })
  await createTotpTmp({ ...pending, encryptedSecret: 'encrypted-secret' })
  await createTotpFailure({ userId: user.id, now: NOW, since: EARLIER, maxFailures: 5 })
  await createPasswordReset(pending)
  return user
}

describe('deleteStaleRows', () => {
  test('退会したユーザーの行を、子テーブルの行ごと消す', async () => {
    const user = await register(taro.email)
    await leaveUser({ userId: user.id })
    await deleteStaleRows({ now: NOW })
    await expect(db.select().from(users)).resolves.toStrictEqual([])
    await expect(db.select().from(userLeave)).resolves.toStrictEqual([])
    await expect(db.select().from(userDetail)).resolves.toStrictEqual([])
    await expect(db.select().from(userLoginHashedPassword)).resolves.toStrictEqual([])
    await expect(db.select().from(userPasswordReset)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotp)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpTmp)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpUse)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpFailure)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toStrictEqual([])
  })

  test('有効なユーザーには触らない', async () => {
    const user = await register(taro.email)
    const left = await register('hanako@example.com')
    await leaveUser({ userId: left.id })
    await deleteStaleRows({ now: NOW })
    await expect(readUserById({ userId: user.id })).resolves.toStrictEqual({
      ...user,
      totpEnabled: true,
    })
    await expect(db.select().from(userPasswordReset)).resolves.toHaveLength(1)
    await expect(db.select().from(userTotpTmp)).resolves.toHaveLength(1)
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(1)
  })

  test.each([
    ['ちょうど切れた', NOW, 0],
    ['まだ切れていない', LATER, 1],
  ])('期限が%s行は %s で %i 行になる', async (_name, expiresAt, remaining) => {
    const user = await createUser(taro)
    await createUserTmp({ email: 'hanako@example.com', now: EARLIER, expiresAt })
    await createPasswordReset({ userId: user.id, now: EARLIER, expiresAt })
    await createTotpTmp({
      userId: user.id,
      encryptedSecret: 'encrypted-secret',
      now: EARLIER,
      expiresAt,
    })
    await createRefreshTokenFamily({
      userId: user.id,
      now: EARLIER,
      familyExpiresAt: expiresAt,
      expiresAt,
      userAgent: undefined,
    })
    await deleteStaleRows({ now: NOW })
    await expect(db.select().from(userTmp)).resolves.toHaveLength(remaining)
    await expect(db.select().from(userPasswordReset)).resolves.toHaveLength(remaining)
    await expect(db.select().from(userTotpTmp)).resolves.toHaveLength(remaining)
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toHaveLength(remaining)
    await expect(db.select().from(userRefreshToken)).resolves.toHaveLength(remaining)
  })

  test('失敗は、原因を持った DatabaseError になる', async () => {
    vi.spyOn(db, 'batch').mockRejectedValue(new Error('D1 is down'))
    const error = await deleteStaleRows({ now: NOW }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })
})
