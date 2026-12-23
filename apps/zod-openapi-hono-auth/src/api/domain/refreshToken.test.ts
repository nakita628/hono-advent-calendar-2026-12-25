import { describe, expect, test } from 'vite-plus/test'

import { makeRefreshTokenFamilyExpiry, readRefreshDecision } from './refreshToken'

const DAY = 60 * 60 * 24

describe('makeRefreshTokenFamilyExpiry', () => {
  const now = new Date('2026-12-01T00:00:00.000Z')

  test('ログインは開始から 30 日後に、最初のトークンは 7 日後に終わる', () => {
    expect(
      makeRefreshTokenFamilyExpiry({ now, maxAge: 7 * DAY, familyMaxAge: 30 * DAY }),
    ).toStrictEqual({
      familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
      expiresAt: new Date('2026-12-08T00:00:00.000Z'),
    })
  })

  test('トークンがログインより長く生きることはない', () => {
    expect(
      makeRefreshTokenFamilyExpiry({ now, maxAge: 7 * DAY, familyMaxAge: 3 * DAY }),
    ).toStrictEqual({
      familyExpiresAt: new Date('2026-12-04T00:00:00.000Z'),
      expiresAt: new Date('2026-12-04T00:00:00.000Z'),
    })
  })
})

describe('readRefreshDecision', () => {
  const now = new Date('2026-12-02T00:00:00.000Z')
  const options = { now, maxAge: 7 * DAY, grace: 30 }
  const family = {
    expiresAt: new Date('2026-12-31T00:00:00.000Z'),
    token: { expiresAt: new Date('2026-12-08T00:00:00.000Z') },
    next: null,
  }
  /** 提示されたトークンを置き換えたトークン。指定した秒数だけ前に発行されたもの。 */
  function makeNext(secondsAgo: number) {
    return {
      tokenId: 'next',
      createdAt: new Date(now.getTime() - secondsAgo * 1000),
      expiresAt: new Date('2026-12-09T00:00:00.000Z'),
    }
  }

  test('無くなったログインは revoked', () => {
    expect(readRefreshDecision({ ...options, family: undefined })).toStrictEqual({
      type: 'revoked',
    })
  })

  test('終わりを過ぎたログインは、トークン自体が期限内でも expired', () => {
    expect(
      readRefreshDecision({ ...options, family: { ...family, expiresAt: now } }),
    ).toStrictEqual({ type: 'expired' })
  })

  test('行の無いトークン（置き換えられ、さらに置き換えられた）は再利用', () => {
    expect(readRefreshDecision({ ...options, family: { ...family, token: null } })).toStrictEqual({
      type: 'reuse',
    })
  })

  test('猶予の時間内に置き換えられたトークンは、置き換えたトークンを得る', () => {
    const next = makeNext(30)
    expect(readRefreshDecision({ ...options, family: { ...family, next } })).toStrictEqual({
      type: 'grace',
      next,
    })
  })

  test('猶予の時間より前に置き換えられたトークンは再利用', () => {
    expect(
      readRefreshDecision({ ...options, family: { ...family, next: makeNext(31) } }),
    ).toStrictEqual({ type: 'reuse' })
  })

  test('使われないまま期限を過ぎたトークンは expired', () => {
    expect(
      readRefreshDecision({ ...options, family: { ...family, token: { expiresAt: now } } }),
    ).toStrictEqual({ type: 'expired' })
  })

  test('今のトークンはローテーションする: 新しいトークンは今から 7 日間有効', () => {
    expect(readRefreshDecision({ ...options, family })).toStrictEqual({
      type: 'rotate',
      expiresAt: new Date('2026-12-09T00:00:00.000Z'),
    })
  })

  test('新しいトークンがログインより長く生きることはない', () => {
    const expiresAt = new Date('2026-12-05T00:00:00.000Z')
    expect(readRefreshDecision({ ...options, family: { ...family, expiresAt } })).toStrictEqual({
      type: 'rotate',
      expiresAt,
    })
  })
})
