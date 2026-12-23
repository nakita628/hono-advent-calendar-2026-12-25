import { describe, expect, test } from 'vite-plus/test'
import * as z from 'zod'

import { readSecondFactorCode, readSecondFactorLock } from './totp'

// ブランドは、本来は handler のリクエストのスキーマが付ける。テストにはリクエストが無いので、ここで
// 付ける。
const code = (value: string) => z.string().brand<'SecondFactorCode'>().parse(value)

const MINUTE = 60 * 1000
const START = new Date('2026-12-01T00:00:00.000Z').getTime()
const at = (minutes: number) => new Date(START + minutes * MINUTE)

describe('readSecondFactorCode', () => {
  test('6 桁の数字は認証アプリのコード', () => {
    expect(readSecondFactorCode({ code: code('492039') })).toStrictEqual({
      type: 'totp',
      code: '492039',
    })
  })

  test('0 で始まる 6 桁の数字も認証アプリのコード', () => {
    expect(readSecondFactorCode({ code: code('000042') })).toStrictEqual({
      type: 'totp',
      code: '000042',
    })
  })

  test('4 文字 × 4 組はリカバリーコード', () => {
    expect(readSecondFactorCode({ code: code('JBSW-Y3DP-EHPK-3PXP') })).toStrictEqual({
      type: 'recovery',
      code: 'JBSW-Y3DP-EHPK-3PXP',
    })
  })

  test('数字だけのリカバリーコードを、認証アプリのコードと取り違えない', () => {
    expect(readSecondFactorCode({ code: code('2345-6723-4567-2345') })).toStrictEqual({
      type: 'recovery',
      code: '2345-6723-4567-2345',
    })
  })
})

describe('readSecondFactorLock', () => {
  test('open: 間違ったコードが無い', () => {
    expect(
      readSecondFactorLock({ now: at(0), failedAt: [], maxFailures: 5, lockSeconds: 900 }),
    ).toStrictEqual({ type: 'open' })
  })

  test('open: 間違ったコードが maxFailures より少ない', () => {
    expect(
      readSecondFactorLock({
        now: at(5),
        failedAt: [at(0), at(1), at(2), at(3)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open' })
  })

  test('locked: maxFailures 回間違えると、いちばん古いものから lockSeconds がたつまでロックする', () => {
    expect(
      readSecondFactorLock({
        now: at(10),
        failedAt: [at(0), at(1), at(2), at(3), at(4)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 300 })
  })

  test('locked: 間違ったコードの順序は関係ない', () => {
    expect(
      readSecondFactorLock({
        now: at(10),
        failedAt: [at(3), at(0), at(4), at(2), at(1)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 300 })
  })

  test('locked: maxFailures 回目の間違いの直後は、lockSeconds の残りだけロックする', () => {
    expect(
      readSecondFactorLock({
        now: at(4),
        failedAt: [at(0), at(1), at(2), at(3), at(4)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 660 })
  })

  test('locked: ロックが終わる 1 秒前', () => {
    expect(
      readSecondFactorLock({
        now: new Date(at(15).getTime() - 1000),
        failedAt: [at(0), at(1), at(2), at(3), at(4)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 1 })
  })

  test('open: いちばん古い間違いからちょうど lockSeconds 後', () => {
    expect(
      readSecondFactorLock({
        now: at(15),
        failedAt: [at(0), at(1), at(2), at(3), at(4)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open' })
  })

  test('open: lockSeconds より前の間違いは、もう数えない', () => {
    expect(
      readSecondFactorLock({
        now: at(20),
        failedAt: [at(0), at(1), at(2), at(18), at(19)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open' })
  })

  test('locked: maxFailures より多い間違いは、新しいものから数える', () => {
    expect(
      readSecondFactorLock({
        now: at(10),
        failedAt: [at(0), at(1), at(2), at(3), at(4), at(5), at(6)],
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 420 })
  })
})
