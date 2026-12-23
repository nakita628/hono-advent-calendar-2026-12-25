import { describe, expect, test } from 'vite-plus/test'
import * as z from 'zod'

import {
  makeSecondFactorState,
  readFirstStepDecision,
  readSecondFactorCode,
  readTotpSetup,
} from './totp'

// ブランドは、本来は handler のリクエストのスキーマが付ける。テストにはリクエストが無いので、ここで
// 付ける。
const code = (value: string) => z.string().brand<'SecondFactorCode'>().parse(value)

const MINUTE = 60 * 1000
const START = new Date('2026-12-01T00:00:00.000Z').getTime()
const at = (minutes: number) => new Date(START + minutes * MINUTE)

// データベースにある暗号化済みの秘密（JWE）。domain は渡すだけで、開かない。
const encryptedSecret =
  'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..MTIzNDU2Nzg5MDEy.Y2lwaGVydGV4dA.dGFnMTIzNDU2Nzg5MDEyMzQ'

describe('readTotpSetup', () => {
  test('pending: 設定を始めていて期限内。秘密を持つ', () => {
    expect(
      readTotpSetup({ tmp: { encryptedSecret, expiresAt: at(10) }, now: at(5) }),
    ).toStrictEqual({ type: 'pending', encryptedSecret })
  })

  test('pending: 設定の期限の 1 ミリ秒前', () => {
    expect(
      readTotpSetup({
        tmp: { encryptedSecret, expiresAt: at(10) },
        now: new Date(at(10).getTime() - 1),
      }),
    ).toStrictEqual({ type: 'pending', encryptedSecret })
  })

  test('none: 設定の期限ちょうど', () => {
    expect(
      readTotpSetup({ tmp: { encryptedSecret, expiresAt: at(10) }, now: at(10) }),
    ).toStrictEqual({ type: 'none' })
  })

  test('none: 設定の期限を過ぎた後', () => {
    expect(
      readTotpSetup({ tmp: { encryptedSecret, expiresAt: at(10) }, now: at(11) }),
    ).toStrictEqual({ type: 'none' })
  })

  test('none: 設定を始めていない', () => {
    expect(readTotpSetup({ tmp: undefined, now: at(5) })).toStrictEqual({ type: 'none' })
  })

  test('none: 期限切れでも、始めていなくても、秘密を持たない', () => {
    expect(readTotpSetup({ tmp: undefined, now: at(5) })).toStrictEqual(
      readTotpSetup({ tmp: { encryptedSecret, expiresAt: at(1) }, now: at(5) }),
    )
  })
})

describe('readFirstStepDecision', () => {
  // データベースが返すユーザー。ただの文字列で、ブランドは付いていない。
  const user = {
    id: 'tz4a98xxat96iws9zmbrgj3a',
    name: 'Taro Yamada',
    email: 'taro@example.com',
    totpEnabled: false,
  }

  test('logIn: 2 段階認証が無効', () => {
    expect(readFirstStepDecision({ user })).toStrictEqual({ type: 'logIn', user })
  })

  test('logIn: ユーザーが持つのは id・name・email・totpEnabled だけ', () => {
    // パスワードでのログインが読む行には、パスワードのハッシュも入っている。
    const row = {
      ...user,
      hashedPassword: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
    }
    expect(readFirstStepDecision({ user: row })).toStrictEqual({ type: 'logIn', user })
  })

  test('askSecondFactor: 2 段階認証が有効。渡すのは ID だけ', () => {
    expect(readFirstStepDecision({ user: { ...user, totpEnabled: true } })).toStrictEqual({
      type: 'askSecondFactor',
      userId: 'tz4a98xxat96iws9zmbrgj3a',
    })
  })
})

describe('makeSecondFactorState', () => {
  test('off: 2 段階認証が無効', () => {
    expect(
      makeSecondFactorState({ factor: undefined, now: at(0), maxFailures: 5, lockSeconds: 900 }),
    ).toStrictEqual({ type: 'off' })
  })

  test('open: 間違ったコードが無い。秘密と、最後の時間ステップを持つ', () => {
    expect(
      makeSecondFactorState({
        factor: { encryptedSecret, lastCounter: 59190720, failedAt: [] },
        now: at(0),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open', encryptedSecret, lastCounter: 59190720 })
  })

  test('open: まだコードを受け付けていないので、最後の時間ステップは無い', () => {
    expect(
      makeSecondFactorState({
        factor: { encryptedSecret, lastCounter: undefined, failedAt: [] },
        now: at(0),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open', encryptedSecret, lastCounter: undefined })
  })

  test('open: 間違ったコードが maxFailures より少ない', () => {
    expect(
      makeSecondFactorState({
        factor: { encryptedSecret, lastCounter: 59190720, failedAt: [at(0), at(1), at(2), at(3)] },
        now: at(5),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open', encryptedSecret, lastCounter: 59190720 })
  })

  test('locked: maxFailures 回間違えると、いちばん古いものから lockSeconds がたつまでロックする', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(0), at(1), at(2), at(3), at(4)],
        },
        now: at(10),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 300 })
  })

  test('locked: 秘密を持たないので、コードと照らし合わせるものが無い', () => {
    expect(
      Object.keys(
        makeSecondFactorState({
          factor: {
            encryptedSecret,
            lastCounter: 59190720,
            failedAt: [at(0), at(1), at(2), at(3), at(4)],
          },
          now: at(10),
          maxFailures: 5,
          lockSeconds: 900,
        }),
      ),
    ).toStrictEqual(['type', 'retryAfter'])
  })

  test('locked: 間違ったコードの順序は関係ない', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(3), at(0), at(4), at(2), at(1)],
        },
        now: at(10),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 300 })
  })

  test('locked: maxFailures 回目の間違いの直後は、lockSeconds の残りだけロックする', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(0), at(1), at(2), at(3), at(4)],
        },
        now: at(4),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 660 })
  })

  test('locked: ロックが終わる 1 秒前', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(0), at(1), at(2), at(3), at(4)],
        },
        now: new Date(at(15).getTime() - 1000),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 1 })
  })

  test('open: いちばん古い間違いからちょうど lockSeconds 後', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(0), at(1), at(2), at(3), at(4)],
        },
        now: at(15),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open', encryptedSecret, lastCounter: 59190720 })
  })

  test('open: lockSeconds より前の間違いは、もう数えない', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(0), at(1), at(2), at(18), at(19)],
        },
        now: at(20),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'open', encryptedSecret, lastCounter: 59190720 })
  })

  test('locked: maxFailures より多い間違いは、新しいものから数える', () => {
    expect(
      makeSecondFactorState({
        factor: {
          encryptedSecret,
          lastCounter: 59190720,
          failedAt: [at(0), at(1), at(2), at(3), at(4), at(5), at(6)],
        },
        now: at(10),
        maxFailures: 5,
        lockSeconds: 900,
      }),
    ).toStrictEqual({ type: 'locked', retryAfter: 420 })
  })
})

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
