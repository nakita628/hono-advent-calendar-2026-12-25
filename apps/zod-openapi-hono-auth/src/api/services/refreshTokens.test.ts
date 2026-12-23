import { eq } from 'drizzle-orm'
import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, ForeignKeyConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import { userRefreshToken, userRefreshTokenFamily } from '@/db'

import {
  createRefreshTokenFamily,
  createRotatedRefreshToken,
  deleteRefreshTokenFamily,
  readRefreshTokenFamily,
} from './refreshTokens'
import { createUser } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const IN_7_DAYS = new Date('2026-12-08T00:00:00.000Z')
const IN_30_DAYS = new Date('2026-12-31T00:00:00.000Z')

/** 指定した種類のクエリをすべて失敗させる。データベースに繋がらない状態を再現する。 */
function breakDatabase(method: 'select' | 'batch' | 'delete') {
  vi.spyOn(db, method).mockImplementation(() => {
    throw new Error('D1 is down')
  })
}

/** ログインした直後のユーザー。系列が 1 つと、その最初のトークン。 */
async function login(email = 'taro@example.com') {
  const user = await createUser({ name: 'Taro', email, hashedPassword: '$2b$10$hash' })
  const family = await createRefreshTokenFamily({
    userId: user.id,
    now: NOW,
    familyExpiresAt: IN_30_DAYS,
    expiresAt: IN_7_DAYS,
  })
  return { userId: user.id, familyId: family.familyId, tokenId: family.tokenId }
}

/** NOW から指定した秒数の後に、トークンを新しいものへ置き換える。 */
function rotate(familyId: string, previousTokenId: string, seconds: number) {
  return createRotatedRefreshToken({
    familyId,
    previousTokenId,
    now: new Date(NOW.getTime() + seconds * 1000),
    expiresAt: IN_7_DAYS,
  })
}

/** 系列が持っているトークンの行の ID。 */
async function readTokenIds(familyId: string) {
  const rows = await db
    .select({ id: userRefreshToken.id })
    .from(userRefreshToken)
    .where(eq(userRefreshToken.familyId, familyId))
  return rows.map((row) => row.id)
}

describe('createRefreshTokenFamily', () => {
  test('ログインを始める: 系列と最初のトークンを作る', async () => {
    const user = await createUser({ name: 'T', email: 't@example.com', hashedPassword: 'hash' })
    const family = await createRefreshTokenFamily({
      userId: user.id,
      now: NOW,
      familyExpiresAt: IN_30_DAYS,
      expiresAt: IN_7_DAYS,
    })
    expect(family).toStrictEqual({
      familyId: expect.any(String),
      tokenId: expect.any(String),
      createdAt: NOW,
      expiresAt: IN_7_DAYS,
    })
    await expect(readRefreshTokenFamily({ userId: user.id, ...family })).resolves.toStrictEqual({
      expiresAt: IN_30_DAYS,
      token: { expiresAt: IN_7_DAYS },
      next: null,
    })
  })

  test('そのユーザーの期限切れのログインだけを消す', async () => {
    const expired = await login()
    const other = await login('other@example.com')
    const now = new Date(IN_30_DAYS.getTime())
    const current = await createRefreshTokenFamily({
      userId: expired.userId,
      now,
      familyExpiresAt: new Date(now.getTime() + 1000),
      expiresAt: new Date(now.getTime() + 1000),
    })
    const rows = await db.select({ id: userRefreshTokenFamily.id }).from(userRefreshTokenFamily)
    expect(rows).toHaveLength(2)
    expect(rows).toStrictEqual(
      expect.arrayContaining([{ id: current.familyId }, { id: other.familyId }]),
    )
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(
      createRefreshTokenFamily({
        userId: 'unknown',
        now: NOW,
        familyExpiresAt: IN_30_DAYS,
        expiresAt: IN_7_DAYS,
      }),
    ).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('readRefreshTokenFamily', () => {
  test('存在しないログインは undefined', async () => {
    const session = await login()
    await expect(
      readRefreshTokenFamily({ ...session, familyId: 'unknown' }),
    ).resolves.toBeUndefined()
  })

  test('別のユーザーのログインは undefined', async () => {
    const session = await login()
    const other = await login('other@example.com')
    await expect(
      readRefreshTokenFamily({ ...session, userId: other.userId }),
    ).resolves.toBeUndefined()
  })

  test('別のログインのトークンは、このログインのトークンではない', async () => {
    const session = await login()
    const other = await login('other@example.com')
    await expect(
      readRefreshTokenFamily({ ...session, tokenId: other.tokenId }),
    ).resolves.toStrictEqual({ expiresAt: IN_30_DAYS, token: null, next: null })
  })

  test('置き換えられたトークンは、置き換えたトークンと一緒に返る', async () => {
    const session = await login()
    const next = await rotate(session.familyId, session.tokenId, 60)
    await expect(readRefreshTokenFamily(session)).resolves.toStrictEqual({
      expiresAt: IN_30_DAYS,
      token: { expiresAt: IN_7_DAYS },
      next,
    })
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(
      readRefreshTokenFamily({ userId: 'u', familyId: 'f', tokenId: 't' }),
    ).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('createRotatedRefreshToken', () => {
  test('提示されたトークンを置き換えるトークンを追加して返す', async () => {
    const session = await login()
    const next = await rotate(session.familyId, session.tokenId, 60)
    expect(next).toStrictEqual({
      tokenId: expect.any(String),
      createdAt: new Date(NOW.getTime() + 60_000),
      expiresAt: IN_7_DAYS,
    })
    expect(next?.tokenId).not.toBe(session.tokenId)
  })

  test('トークンの置き換えは 1 回だけ: 2 回目のローテーションは 1 回目のトークンを得る', async () => {
    const session = await login()
    const first = await rotate(session.familyId, session.tokenId, 60)
    const second = await rotate(session.familyId, session.tokenId, 61)
    expect(second).toStrictEqual(first)
    await expect(readTokenIds(session.familyId)).resolves.toHaveLength(2)
  })

  test('同時の 2 つのローテーションは同じトークンを得る', async () => {
    const session = await login()
    const [first, second] = await Promise.all([
      rotate(session.familyId, session.tokenId, 60),
      rotate(session.familyId, session.tokenId, 60),
    ])
    expect(second).toStrictEqual(first)
  })

  test('系列は今のトークンと 1 つ前のトークンだけを持ち、それより古いものは持たない', async () => {
    const session = await login()
    const second = await rotate(session.familyId, session.tokenId, 60)
    const third = await rotate(session.familyId, second?.tokenId ?? '', 120)
    const ids = await readTokenIds(session.familyId)
    expect(ids).toHaveLength(2)
    expect(ids).toStrictEqual(expect.arrayContaining([second?.tokenId, third?.tokenId]))
  })

  test('その間に消されたログインは ForeignKeyConstraintError になる', async () => {
    const session = await login()
    await deleteRefreshTokenFamily({ familyId: session.familyId })
    await expect(rotate(session.familyId, session.tokenId, 60)).rejects.toBeInstanceOf(
      ForeignKeyConstraintError,
    )
  })

  test('それ以外の失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(rotate('family', 'token', 60)).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('deleteRefreshTokenFamily', () => {
  test('そのログインとそのトークンだけを消す', async () => {
    const session = await login()
    const other = await login('other@example.com')
    await deleteRefreshTokenFamily({ familyId: session.familyId })
    await expect(readRefreshTokenFamily(session)).resolves.toBeUndefined()
    await expect(readTokenIds(session.familyId)).resolves.toStrictEqual([])
    await expect(readRefreshTokenFamily(other)).resolves.toBeDefined()
  })

  test('すでに無いログインを消してもエラーにならない', async () => {
    await expect(deleteRefreshTokenFamily({ familyId: 'unknown' })).resolves.toBeUndefined()
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('delete')
    await expect(deleteRefreshTokenFamily({ familyId: 'unknown' })).rejects.toBeInstanceOf(
      DatabaseError,
    )
  })
})
