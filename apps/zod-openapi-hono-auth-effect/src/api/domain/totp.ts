import * as z from 'zod'

const ReadSecondFactorCodeInput = z
  .object({
    code: z.string().brand<'SecondFactorCode'>().meta({
      description:
        '2 段階目で入力されたもの。6 桁の数字か、リカバリーコード（前後の空白を除き、大文字にしたもの）',
      example: '492039',
    }),
  })
  .readonly()
  .meta({ description: '2 段階目で入力されたコードの種類を見分けるための入力' })

/**
 * 2 段階目で入力されたコードの種類を見分ける。6 桁の数字は認証アプリのコード（TOTP）、それ以外は
 * リカバリーコード。2 つは確かめ方が違う。リカバリーコードは 4 文字 × 4 組なので、6 桁の数字になる
 * ことはない。
 *
 * @param input.code - 2 段階目で入力されたもの
 * @returns `{ type: 'totp', code }` または `{ type: 'recovery', code }`
 * @example
 * readSecondFactorCode({ code: '492039' })
 * // => { type: 'totp', code: '492039' }
 * readSecondFactorCode({ code: 'JBSW-Y3DP-EHPK-3PXP' })
 * // => { type: 'recovery', code: 'JBSW-Y3DP-EHPK-3PXP' }
 */
export const readSecondFactorCode = (input: z.infer<typeof ReadSecondFactorCodeInput>) => {
  if (/^\d{6}$/u.test(input.code)) {
    return { type: 'totp', code: input.code } as const
  }
  return { type: 'recovery', code: input.code } as const
}

const ReadSecondFactorLockInput = z
  .object({
    now: z.date().meta({ description: '現在時刻' }),
    failedAt: z
      .array(z.date().meta({ description: '間違ったコードが入力された時刻（1 回分）' }))
      .readonly()
      .meta({ description: 'そのユーザーの間違ったコードが入力された時刻（順不同）' }),
    maxFailures: z
      .number()
      .meta({ description: '2 段階目をロックする、間違ったコードの回数', example: 5 }),
    lockSeconds: z.number().meta({
      description: '間違ったコードを数える時間であり、ロックが続く時間（秒）',
      example: 900,
    }),
  })
  .readonly()
  .meta({ description: 'ユーザーの 2 段階目がロックされているかどうかを決めるための入力' })

/**
 * ユーザーの 2 段階目がロックされているかを決める。
 *
 * コードは 6 桁なので、試し続ければ当てられる。`lockSeconds` のうちに `maxFailures` 回間違えると、
 * そのうちいちばん古いものが `lockSeconds` たつまで 2 段階目をロックする。その間はどのコードも
 * 見ない（正しいコードも）。`lockSeconds` より前の間違ったコードは、もう数えない。
 *
 * @param input.now - 現在時刻
 * @param input.failedAt - そのユーザーの間違ったコードが入力された時刻（順不同）
 * @param input.maxFailures - 2 段階目をロックする、間違ったコードの回数
 * @param input.lockSeconds - 間違ったコードを数える時間であり、ロックが続く時間（秒）
 * @returns `{ type: 'open' }`、または残りの秒数が付いた `{ type: 'locked', retryAfter }`
 * @example
 * readSecondFactorLock({
 *   now: new Date('2026-12-01T00:10:00.000Z'),
 *   failedAt: [
 *     new Date('2026-12-01T00:00:00.000Z'),
 *     new Date('2026-12-01T00:01:00.000Z'),
 *     new Date('2026-12-01T00:02:00.000Z'),
 *     new Date('2026-12-01T00:03:00.000Z'),
 *     new Date('2026-12-01T00:04:00.000Z'),
 *   ],
 *   maxFailures: 5,
 *   lockSeconds: 900,
 * })
 * // => { type: 'locked', retryAfter: 300 }
 */
export const readSecondFactorLock = (input: z.infer<typeof ReadSecondFactorLockInput>) => {
  const lockMilliseconds = input.lockSeconds * 1000
  const counted = input.failedAt
    .map((failed) => failed.getTime())
    .filter((failed) => failed > input.now.getTime() - lockMilliseconds)
    .toSorted((a, b) => b - a)
  // `maxFailures` 回目になった間違ったコード。これが数えられなくなったときに、ロックが終わる。
  const locking = counted.at(input.maxFailures - 1)
  if (locking === undefined) {
    return { type: 'open' } as const
  }
  return {
    type: 'locked',
    retryAfter: Math.ceil((locking + lockMilliseconds - input.now.getTime()) / 1000),
  } as const
}
