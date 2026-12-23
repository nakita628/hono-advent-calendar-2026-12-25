import { describe, expect, test } from 'vite-plus/test'

import {
  makeRefreshTokenFamilyExpiry,
  makeRefreshTokenState,
  readRefreshDecision,
} from './refreshToken'

const WEEK = 60 * 60 * 24 * 7
const MONTH = 60 * 60 * 24 * 30

describe('makeRefreshTokenFamilyExpiry', () => {
  test('ログインは familyMaxAge 後に、最初のトークンは maxAge 後に終わる', () => {
    expect(
      makeRefreshTokenFamilyExpiry({
        now: new Date('2026-12-01T00:00:00.000Z'),
        maxAge: WEEK,
        familyMaxAge: MONTH,
      }),
    ).toStrictEqual({
      familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
      expiresAt: new Date('2026-12-08T00:00:00.000Z'),
    })
  })

  test('最初のトークンがログインより長く生きることはない', () => {
    expect(
      makeRefreshTokenFamilyExpiry({
        now: new Date('2026-12-01T00:00:00.000Z'),
        maxAge: MONTH,
        familyMaxAge: WEEK,
      }),
    ).toStrictEqual({
      familyExpiresAt: new Date('2026-12-08T00:00:00.000Z'),
      expiresAt: new Date('2026-12-08T00:00:00.000Z'),
    })
  })
})

describe('makeRefreshTokenState', () => {
  test('loginEnded: データベースにログインが無い', () => {
    expect(makeRefreshTokenState({ family: undefined })).toStrictEqual({ type: 'loginEnded' })
  })

  test('forgotten: ログインはあるが、トークンの行が無い', () => {
    expect(
      makeRefreshTokenState({
        family: { expiresAt: new Date('2026-12-31T00:00:00.000Z'), token: null, next: null },
      }),
    ).toStrictEqual({
      type: 'forgotten',
      familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
    })
  })

  test('replaced: トークンに後継がある（トークン自身の期限は状態に含めない）', () => {
    const next = {
      tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
      createdAt: new Date('2026-12-02T00:00:00.000Z'),
      expiresAt: new Date('2026-12-09T00:00:00.000Z'),
    }
    expect(
      makeRefreshTokenState({
        family: {
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
          token: { expiresAt: new Date('2026-12-08T00:00:00.000Z') },
          next,
        },
      }),
    ).toStrictEqual({
      type: 'replaced',
      familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
      next,
    })
  })

  test('current: トークンに後継が無い', () => {
    expect(
      makeRefreshTokenState({
        family: {
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
          token: { expiresAt: new Date('2026-12-08T00:00:00.000Z') },
          next: null,
        },
      }),
    ).toStrictEqual({
      type: 'current',
      familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
      expiresAt: new Date('2026-12-08T00:00:00.000Z'),
    })
  })

  test('forgotten: ありえない行（後継はあるのに、トークンの行が無い）も forgotten とみなす', () => {
    expect(
      makeRefreshTokenState({
        family: {
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
          token: null,
          next: {
            tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
            createdAt: new Date('2026-12-02T00:00:00.000Z'),
            expiresAt: new Date('2026-12-09T00:00:00.000Z'),
          },
        },
      }),
    ).toStrictEqual({
      type: 'forgotten',
      familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
    })
  })
})

describe('readRefreshDecision', () => {
  test('revoked: ログインがもう無い', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-02T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: { type: 'loginEnded' },
      }),
    ).toStrictEqual({ type: 'revoked' })
  })

  test('rotate: 現在のトークンは、maxAge だけ有効なトークンに置き換える', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-02T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'current',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          expiresAt: new Date('2026-12-08T00:00:00.000Z'),
        },
      }),
    ).toStrictEqual({ type: 'rotate', expiresAt: new Date('2026-12-09T00:00:00.000Z') })
  })

  test('rotate: 新しいトークンがログインより長く生きることはない', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-28T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'current',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          expiresAt: new Date('2026-12-30T00:00:00.000Z'),
        },
      }),
    ).toStrictEqual({ type: 'rotate', expiresAt: new Date('2026-12-31T00:00:00.000Z') })
  })

  test('expired: ログインが期限に達した（トークンが未使用でも）', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-31T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'current',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
        },
      }),
    ).toStrictEqual({ type: 'expired' })
  })

  test('expired: トークンが使われないまま期限を過ぎた', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-08T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'current',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          expiresAt: new Date('2026-12-08T00:00:00.000Z'),
        },
      }),
    ).toStrictEqual({ type: 'expired' })
  })

  test('rotate: トークンの期限の 1 ミリ秒前', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-07T23:59:59.999Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'current',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          expiresAt: new Date('2026-12-08T00:00:00.000Z'),
        },
      }),
    ).toStrictEqual({ type: 'rotate', expiresAt: new Date('2026-12-14T23:59:59.999Z') })
  })

  test('grace: 30 秒以内に置き換えられたトークンには、後継のトークンを返す', () => {
    const next = {
      tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
      createdAt: new Date('2026-12-02T00:00:00.000Z'),
      expiresAt: new Date('2026-12-09T00:00:00.000Z'),
    }
    expect(
      readRefreshDecision({
        now: new Date('2026-12-02T00:00:30.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'replaced',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          next,
        },
      }),
    ).toStrictEqual({ type: 'grace', next })
  })

  test('reuse: 30 秒より前に置き換えられたトークンが、また提示された', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-02T00:00:30.001Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'replaced',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          next: {
            tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
            createdAt: new Date('2026-12-02T00:00:00.000Z'),
            expiresAt: new Date('2026-12-09T00:00:00.000Z'),
          },
        },
      }),
    ).toStrictEqual({ type: 'reuse' })
  })

  test('reuse: ログインがもうトークンを持っていない（置き換えられ、後継もさらに置き換えられた）', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-02T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: { type: 'forgotten', familyExpiresAt: new Date('2026-12-31T00:00:00.000Z') },
      }),
    ).toStrictEqual({ type: 'reuse' })
  })

  test('reuse: 何日も前に置き換えられたトークン（自分の期限もとうに過ぎている）', () => {
    expect(
      readRefreshDecision({
        now: new Date('2026-12-10T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'replaced',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          next: {
            tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
            createdAt: new Date('2026-12-02T00:00:00.000Z'),
            expiresAt: new Date('2026-12-09T00:00:00.000Z'),
          },
        },
      }),
    ).toStrictEqual({ type: 'reuse' })
  })

  test('expired: 期限を過ぎたログインは、forgotten のトークンでもう一度失効させない', () => {
    expect(
      readRefreshDecision({
        now: new Date('2027-01-01T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: { type: 'forgotten', familyExpiresAt: new Date('2026-12-31T00:00:00.000Z') },
      }),
    ).toStrictEqual({ type: 'expired' })
  })

  test('expired: 猶予の時間がログインより長く続くことはない', () => {
    const next = {
      tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
      createdAt: new Date('2026-12-30T23:59:50.000Z'),
      expiresAt: new Date('2026-12-31T00:00:00.000Z'),
    }
    expect(
      readRefreshDecision({
        now: new Date('2026-12-31T00:00:00.000Z'),
        maxAge: WEEK,
        grace: 30,
        state: {
          type: 'replaced',
          familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
          next,
        },
      }),
    ).toStrictEqual({ type: 'expired' })
  })
})
