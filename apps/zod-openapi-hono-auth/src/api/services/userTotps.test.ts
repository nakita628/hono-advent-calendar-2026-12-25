import { sha256 } from 'hono/utils/crypto'
import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, UniqueConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import { userTotp, userTotpFailure, userTotpRecoveryCode, userTotpTmp, userTotpUse } from '@/db'

import { createUser } from './users'
import {
  createTotp,
  createTotpFailure,
  createTotpTmp,
  createTotpUse,
  deleteRecoveryCode,
  deleteTotp,
  deleteTotpFailures,
  readSecondFactor,
  readTotpTmp,
} from './userTotps'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const IN_10_MINUTES = new Date('2026-12-01T00:10:00.000Z')
const COUNTER = 59_000_000
const RECOVERY_CODES = ['JBSW-Y3DP-EHPK-3PXP', 'KRSX-G5BA-ONSW-G4TF']

/** NOW から指定した秒数の後の時刻。 */
function after(seconds: number) {
  return new Date(NOW.getTime() + seconds * 1000)
}

/** 指定した種類のクエリをすべて失敗させる。データベースに繋がらない状態を再現する。 */
function breakDatabase(method: 'select' | 'batch' | 'delete') {
  vi.spyOn(db, method).mockImplementation(() => {
    throw new Error('D1 is down')
  })
}

/** パスワードログインのユーザーを登録し、その ID を返す。 */
async function register(email = 'taro@example.com') {
  const user = await createUser({ name: 'Taro', email, hashedPassword: '$2b$10$hash' })
  return user.id
}

/** ユーザーを登録し、2 段階認証を有効にする。 */
async function registerWithTotp(email = 'taro@example.com') {
  const userId = await register(email)
  await createTotp({
    userId,
    encryptedSecret: `encrypted-secret-of-${email}`,
    counter: COUNTER,
    recoveryCodes: RECOVERY_CODES.map((code) => `${code}-${email}`),
    now: NOW,
  })
  return userId
}

/** 2 段階目の試行を 1 回数える。上限は 5 回、数える時間は 15 分。 */
function countAttempt(userId: string, now: Date) {
  return createTotpFailure({
    userId,
    now,
    since: new Date(now.getTime() - 900_000),
    maxFailures: 5,
  })
}

describe('createTotpTmp / readTotpTmp', () => {
  test('設定の秘密を、コードで確かめるまで持っておく', async () => {
    const userId = await register()
    await createTotpTmp({ userId, encryptedSecret: 'secret-1', now: NOW, expiresAt: IN_10_MINUTES })
    await expect(readTotpTmp({ userId, now: NOW })).resolves.toStrictEqual({
      encryptedSecret: 'secret-1',
    })
  })

  test('設定を始めただけでは、2 段階認証は有効にならない', async () => {
    const userId = await register()
    await createTotpTmp({ userId, encryptedSecret: 'secret-1', now: NOW, expiresAt: IN_10_MINUTES })
    await expect(readSecondFactor({ userId })).resolves.toBeUndefined()
  })

  test('もう一度始めると、秘密を置き換える（設定はユーザーごとに 1 つ）', async () => {
    const userId = await register()
    await createTotpTmp({ userId, encryptedSecret: 'secret-1', now: NOW, expiresAt: IN_10_MINUTES })
    await createTotpTmp({ userId, encryptedSecret: 'secret-2', now: NOW, expiresAt: IN_10_MINUTES })
    await expect(db.select().from(userTotpTmp)).resolves.toStrictEqual([
      { userId, encryptedSecret: 'secret-2', expiresAt: IN_10_MINUTES, createdAt: NOW },
    ])
  })

  test('ほかのユーザーの設定は読めず、置き換えもしない', async () => {
    const userId = await register()
    const otherId = await register('hanako@example.com')
    await createTotpTmp({ userId, encryptedSecret: 'secret-1', now: NOW, expiresAt: IN_10_MINUTES })
    await createTotpTmp({
      userId: otherId,
      encryptedSecret: 'secret-2',
      now: NOW,
      expiresAt: IN_10_MINUTES,
    })
    await expect(readTotpTmp({ userId, now: NOW })).resolves.toStrictEqual({
      encryptedSecret: 'secret-1',
    })
  })

  test('設定は期限の直前まで使え、期限ちょうどからは見つからない', async () => {
    const userId = await register()
    await createTotpTmp({ userId, encryptedSecret: 'secret-1', now: NOW, expiresAt: IN_10_MINUTES })
    await expect(
      readTotpTmp({ userId, now: new Date(IN_10_MINUTES.getTime() - 1) }),
    ).resolves.toStrictEqual({ encryptedSecret: 'secret-1' })
    await expect(readTotpTmp({ userId, now: IN_10_MINUTES })).resolves.toBeUndefined()
  })

  test('設定を始めていなければ undefined', async () => {
    const userId = await register()
    await expect(readTotpTmp({ userId, now: NOW })).resolves.toBeUndefined()
  })

  test('書き込みの失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('batch')
    const error = await createTotpTmp({
      userId: 'unknown',
      encryptedSecret: 'secret-1',
      now: NOW,
      expiresAt: IN_10_MINUTES,
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })

  test('読み取りの失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readTotpTmp({ userId: 'unknown', now: NOW })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('createTotp', () => {
  test('秘密を user_totp_tmp から user_totp へ移す', async () => {
    const userId = await register()
    await createTotpTmp({ userId, encryptedSecret: 'secret-1', now: NOW, expiresAt: IN_10_MINUTES })
    await createTotp({
      userId,
      encryptedSecret: 'secret-1',
      counter: COUNTER,
      recoveryCodes: RECOVERY_CODES,
      now: NOW,
    })
    await expect(db.select().from(userTotp)).resolves.toStrictEqual([
      { userId, encryptedSecret: 'secret-1', createdAt: NOW },
    ])
    await expect(db.select().from(userTotpTmp)).resolves.toStrictEqual([])
  })

  test('設定を確かめたコードの時間ステップを保存する（同じコードで後からログインできない）', async () => {
    const userId = await registerWithTotp()
    await expect(
      db.select({ userId: userTotpUse.userId, counter: userTotpUse.counter }).from(userTotpUse),
    ).resolves.toStrictEqual([{ userId, counter: COUNTER }])
  })

  test('リカバリーコードは SHA-256 ハッシュだけを保存する', async () => {
    const userId = await register()
    await createTotp({
      userId,
      encryptedSecret: 'secret-1',
      counter: COUNTER,
      recoveryCodes: RECOVERY_CODES,
      now: NOW,
    })
    await expect(
      db
        .select({ userId: userTotpRecoveryCode.userId, codeHash: userTotpRecoveryCode.codeHash })
        .from(userTotpRecoveryCode),
    ).resolves.toStrictEqual([
      { userId, codeHash: await sha256('JBSW-Y3DP-EHPK-3PXP') },
      { userId, codeHash: await sha256('KRSX-G5BA-ONSW-G4TF') },
    ])
  })

  test('すでに有効なら UniqueConstraintError になり、2 回目は何も保存しない', async () => {
    const userId = await registerWithTotp()
    await expect(
      createTotp({
        userId,
        encryptedSecret: 'secret-2',
        counter: COUNTER + 1,
        recoveryCodes: ['AAAA-BBBB-CCCC-DDDD'],
        now: NOW,
      }),
    ).rejects.toBeInstanceOf(UniqueConstraintError)
    await expect(
      db.select({ encryptedSecret: userTotp.encryptedSecret }).from(userTotp),
    ).resolves.toStrictEqual([{ encryptedSecret: 'encrypted-secret-of-taro@example.com' }])
    await expect(db.select().from(userTotpUse)).resolves.toHaveLength(1)
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(2)
  })

  test('Web Crypto API が無い環境では、リカバリーコードをハッシュ無しで保存せずに失敗する', async () => {
    const userId = await register()
    vi.stubGlobal('crypto', {})
    await expect(
      createTotp({
        userId,
        encryptedSecret: 'secret-1',
        counter: COUNTER,
        recoveryCodes: RECOVERY_CODES,
        now: NOW,
      }),
    ).rejects.toThrow('expected string, received null')
    vi.unstubAllGlobals()
    await expect(db.select().from(userTotp)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toStrictEqual([])
  })

  test('それ以外の失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('batch')
    const error = await createTotp({
      userId: 'unknown',
      encryptedSecret: 'secret-1',
      counter: COUNTER,
      recoveryCodes: RECOVERY_CODES,
      now: NOW,
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })
})

describe('readSecondFactor', () => {
  test('2 段階認証が無効なら undefined', async () => {
    const userId = await register()
    await expect(readSecondFactor({ userId })).resolves.toBeUndefined()
  })

  test('有効なら、秘密と、最後に受け付けた時間ステップと、間違いの時刻を返す', async () => {
    const userId = await registerWithTotp()
    await expect(readSecondFactor({ userId })).resolves.toStrictEqual({
      encryptedSecret: 'encrypted-secret-of-taro@example.com',
      lastCounter: COUNTER,
      failedAt: [],
    })
  })

  test('時間ステップは、受け付けた中でいちばん新しいものを返す', async () => {
    const userId = await registerWithTotp()
    await createTotpUse({ userId, counter: COUNTER + 3, now: NOW })
    await createTotpUse({ userId, counter: COUNTER + 1, now: NOW })
    await expect(readSecondFactor({ userId })).resolves.toHaveProperty('lastCounter', COUNTER + 3)
  })

  test('間違ったコードが入力された時刻をすべて返す', async () => {
    const userId = await registerWithTotp()
    await countAttempt(userId, after(0))
    await countAttempt(userId, after(60))
    await expect(readSecondFactor({ userId })).resolves.toHaveProperty('failedAt', [
      after(0),
      after(60),
    ])
  })

  test('ほかのユーザーの時間ステップや間違いは混ざらない', async () => {
    const userId = await registerWithTotp()
    const otherId = await registerWithTotp('hanako@example.com')
    await createTotpUse({ userId: otherId, counter: COUNTER + 9, now: NOW })
    await countAttempt(otherId, NOW)
    await expect(readSecondFactor({ userId })).resolves.toStrictEqual({
      encryptedSecret: 'encrypted-secret-of-taro@example.com',
      lastCounter: COUNTER,
      failedAt: [],
    })
  })

  test('受け付けた時間ステップの行が無ければ、lastCounter は undefined', async () => {
    const userId = await register()
    await db.insert(userTotp).values({ userId, encryptedSecret: 'secret-1', createdAt: NOW })
    await expect(readSecondFactor({ userId })).resolves.toStrictEqual({
      encryptedSecret: 'secret-1',
      lastCounter: undefined,
      failedAt: [],
    })
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(readSecondFactor({ userId: 'unknown' })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('deleteTotp', () => {
  test('秘密と、それに属するものをすべて削除する', async () => {
    const userId = await registerWithTotp()
    await createTotpTmp({ userId, encryptedSecret: 'secret-2', now: NOW, expiresAt: IN_10_MINUTES })
    await countAttempt(userId, NOW)
    await deleteTotp({ userId })
    await expect(readSecondFactor({ userId })).resolves.toBeUndefined()
    await expect(db.select().from(userTotp)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpTmp)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpUse)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpFailure)).resolves.toStrictEqual([])
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toStrictEqual([])
  })

  test('ほかのユーザーの 2 段階認証は残す', async () => {
    const userId = await registerWithTotp()
    const otherId = await registerWithTotp('hanako@example.com')
    await deleteTotp({ userId })
    await expect(db.select({ userId: userTotp.userId }).from(userTotp)).resolves.toStrictEqual([
      { userId: otherId },
    ])
    await expect(db.select().from(userTotpUse)).resolves.toHaveLength(1)
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(2)
  })

  test('無効にした後は、もう一度有効にできる', async () => {
    const userId = await registerWithTotp()
    await deleteTotp({ userId })
    await expect(
      createTotp({
        userId,
        encryptedSecret: 'secret-2',
        counter: COUNTER,
        recoveryCodes: RECOVERY_CODES,
        now: NOW,
      }),
    ).resolves.toBeUndefined()
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(deleteTotp({ userId: 'unknown' })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('createTotpUse', () => {
  test('受け付けたコードの時間ステップを保存する', async () => {
    const userId = await registerWithTotp()
    await createTotpUse({ userId, counter: COUNTER + 1, now: after(30) })
    await expect(
      db
        .select({ counter: userTotpUse.counter, createdAt: userTotpUse.createdAt })
        .from(userTotpUse),
    ).resolves.toStrictEqual([
      { counter: COUNTER, createdAt: NOW },
      { counter: COUNTER + 1, createdAt: after(30) },
    ])
  })

  test('同じ時間ステップは 2 回保存できない: 2 回目は UniqueConstraintError', async () => {
    const userId = await registerWithTotp()
    await createTotpUse({ userId, counter: COUNTER + 1, now: NOW })
    await expect(createTotpUse({ userId, counter: COUNTER + 1, now: NOW })).rejects.toBeInstanceOf(
      UniqueConstraintError,
    )
  })

  test('同じコードを持ったリクエストが同時に来ても、保存できるのは 1 つだけ', async () => {
    const userId = await registerWithTotp()
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => createTotpUse({ userId, counter: COUNTER + 1, now: NOW })),
    )
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(
      results.filter(
        (result) => result.status === 'rejected' && result.reason instanceof UniqueConstraintError,
      ),
    ).toHaveLength(7)
  })

  test('ほかのユーザーの同じ時間ステップは邪魔しない', async () => {
    const userId = await registerWithTotp()
    const otherId = await registerWithTotp('hanako@example.com')
    await createTotpUse({ userId, counter: COUNTER + 1, now: NOW })
    await expect(
      createTotpUse({ userId: otherId, counter: COUNTER + 1, now: NOW }),
    ).resolves.toBeUndefined()
  })

  test('20 ステップより前の行を削除し、直近の行は残す', async () => {
    const userId = await registerWithTotp()
    await createTotpUse({ userId, counter: COUNTER + 1, now: NOW })
    await createTotpUse({ userId, counter: COUNTER + 21, now: NOW })
    await expect(
      db.select({ counter: userTotpUse.counter }).from(userTotpUse),
    ).resolves.toStrictEqual([{ counter: COUNTER + 1 }, { counter: COUNTER + 21 }])
  })

  test('それ以外の失敗は DatabaseError になる', async () => {
    breakDatabase('batch')
    await expect(
      createTotpUse({ userId: 'unknown', counter: COUNTER, now: NOW }),
    ).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('createTotpFailure', () => {
  test('試行を数え、入力された時刻の行を足す', async () => {
    const userId = await registerWithTotp()
    await expect(countAttempt(userId, NOW)).resolves.toBe(true)
    await expect(db.select().from(userTotpFailure)).resolves.toStrictEqual([
      { id: expect.any(String), userId, createdAt: NOW },
    ])
  })

  test('5 回までは数え、6 回目からは数えない（行も増えない）', async () => {
    const userId = await registerWithTotp()
    const counted = []
    for (const seconds of [0, 1, 2, 3, 4, 5, 6]) {
      counted.push(await countAttempt(userId, after(seconds)))
    }
    expect(counted).toStrictEqual([true, true, true, true, true, false, false])
    await expect(db.select().from(userTotpFailure)).resolves.toHaveLength(5)
  })

  test('同時に届いた 30 回の試行のうち、数えるのは 5 回だけ', async () => {
    const userId = await registerWithTotp()
    const counted = await Promise.all(Array.from({ length: 30 }, () => countAttempt(userId, NOW)))
    expect(counted.filter(Boolean)).toHaveLength(5)
    await expect(db.select().from(userTotpFailure)).resolves.toHaveLength(5)
  })

  test('数える時間（15 分）より前の間違いは削除し、もう数えない', async () => {
    const userId = await registerWithTotp()
    for (const seconds of [0, 1, 2, 3, 4]) {
      await countAttempt(userId, after(seconds))
    }
    await expect(countAttempt(userId, after(899))).resolves.toBe(false)
    // 15 分後ちょうどに、いちばん古い行（0 秒）が数えられなくなる。
    await expect(countAttempt(userId, after(900))).resolves.toBe(true)
    await expect(
      db.select({ createdAt: userTotpFailure.createdAt }).from(userTotpFailure),
    ).resolves.toStrictEqual([
      { createdAt: after(1) },
      { createdAt: after(2) },
      { createdAt: after(3) },
      { createdAt: after(4) },
      { createdAt: after(900) },
    ])
  })

  test('ほかのユーザーの間違いは数えない', async () => {
    const userId = await registerWithTotp()
    const otherId = await registerWithTotp('hanako@example.com')
    for (const seconds of [0, 1, 2, 3, 4]) {
      await countAttempt(otherId, after(seconds))
    }
    await expect(countAttempt(userId, after(5))).resolves.toBe(true)
  })

  test('2 段階認証が無効なユーザーの試行は数えない', async () => {
    const userId = await register()
    await expect(countAttempt(userId, NOW)).resolves.toBe(false)
    await expect(db.select().from(userTotpFailure)).resolves.toStrictEqual([])
  })

  test('失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('batch')
    const error = await countAttempt('unknown', NOW).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })
})

describe('deleteTotpFailures', () => {
  test('そのユーザーの間違いを忘れ、ほかのユーザーの間違いは残す', async () => {
    const userId = await registerWithTotp()
    const otherId = await registerWithTotp('hanako@example.com')
    await countAttempt(userId, after(0))
    await countAttempt(userId, after(1))
    await countAttempt(otherId, after(2))
    await deleteTotpFailures({ userId })
    await expect(
      db.select({ userId: userTotpFailure.userId }).from(userTotpFailure),
    ).resolves.toStrictEqual([{ userId: otherId }])
  })

  test('忘れた後は、また 5 回まで数えられる', async () => {
    const userId = await registerWithTotp()
    for (const seconds of [0, 1, 2, 3, 4]) {
      await countAttempt(userId, after(seconds))
    }
    await deleteTotpFailures({ userId })
    await expect(countAttempt(userId, after(5))).resolves.toBe(true)
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('delete')
    await expect(deleteTotpFailures({ userId: 'unknown' })).rejects.toBeInstanceOf(DatabaseError)
  })
})

describe('deleteRecoveryCode', () => {
  test('そのユーザーの未使用のコードなら true を返し、行を削除する', async () => {
    const userId = await register()
    await createTotp({
      userId,
      encryptedSecret: 'secret-1',
      counter: COUNTER,
      recoveryCodes: RECOVERY_CODES,
      now: NOW,
    })
    await expect(deleteRecoveryCode({ userId, code: 'JBSW-Y3DP-EHPK-3PXP' })).resolves.toBe(true)
    await expect(
      db.select({ codeHash: userTotpRecoveryCode.codeHash }).from(userTotpRecoveryCode),
    ).resolves.toStrictEqual([{ codeHash: await sha256('KRSX-G5BA-ONSW-G4TF') }])
  })

  test('Web Crypto API が無い環境では、ハッシュ無しで探さずに失敗する', async () => {
    const userId = await registerWithTotp()
    vi.stubGlobal('crypto', {})
    await expect(deleteRecoveryCode({ userId, code: 'JBSW-Y3DP-EHPK-3PXP' })).rejects.toThrow(
      'expected string, received null',
    )
  })

  test('コードが使えるのは 1 回だけ: 2 回目は false', async () => {
    const userId = await register()
    await createTotp({
      userId,
      encryptedSecret: 'secret-1',
      counter: COUNTER,
      recoveryCodes: RECOVERY_CODES,
      now: NOW,
    })
    await deleteRecoveryCode({ userId, code: 'JBSW-Y3DP-EHPK-3PXP' })
    await expect(deleteRecoveryCode({ userId, code: 'JBSW-Y3DP-EHPK-3PXP' })).resolves.toBe(false)
  })

  test('同じコードを持ったリクエストが同時に来ても、使えるのは 1 つだけ', async () => {
    const userId = await register()
    await createTotp({
      userId,
      encryptedSecret: 'secret-1',
      counter: COUNTER,
      recoveryCodes: RECOVERY_CODES,
      now: NOW,
    })
    const used = await Promise.all(
      Array.from({ length: 8 }, () => deleteRecoveryCode({ userId, code: 'JBSW-Y3DP-EHPK-3PXP' })),
    )
    expect(used.filter(Boolean)).toHaveLength(1)
  })

  test('知らないコードは false で、何も削除しない', async () => {
    const userId = await registerWithTotp()
    await expect(deleteRecoveryCode({ userId, code: 'AAAA-BBBB-CCCC-DDDD' })).resolves.toBe(false)
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(2)
  })

  test('ほかのユーザーのコードは使えず、そのユーザーのコードも減らない', async () => {
    const userId = await registerWithTotp()
    await registerWithTotp('hanako@example.com')
    await expect(
      deleteRecoveryCode({ userId, code: 'JBSW-Y3DP-EHPK-3PXP-hanako@example.com' }),
    ).resolves.toBe(false)
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(4)
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('delete')
    await expect(
      deleteRecoveryCode({ userId: 'unknown', code: 'JBSW-Y3DP-EHPK-3PXP' }),
    ).rejects.toBeInstanceOf(DatabaseError)
  })
})
