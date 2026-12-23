type ReadSecondFactorCodeInput = {
  /** 2 段階目で入力されたもの。6 桁の数字か、リカバリーコード（前後の空白を除き、大文字にしたもの） */
  readonly code: string
}

/**
 * 2 段階目で入力されたコードの種類を見分ける。6 桁の数字は認証アプリのコード（TOTP）、それ
 * 以外はリカバリーコード。2 つは確かめ方が違う。リカバリーコードは 4 文字 × 4 組なので、
 * 6 桁の数字になることはない。
 *
 * @returns `{ type: 'totp', code }` または `{ type: 'recovery', code }`
 */
export function readSecondFactorCode(input: ReadSecondFactorCodeInput) {
  if (/^\d{6}$/u.test(input.code)) {
    return { type: 'totp', code: input.code } as const
  }
  return { type: 'recovery', code: input.code } as const
}

type ReadSecondFactorLockInput = {
  /** 現在時刻 */
  readonly now: Date
  /** そのユーザーの間違ったコードが入力された時刻（順不同） */
  readonly failedAt: readonly Date[]
  /** 2 段階目をロックする、間違ったコードの回数 */
  readonly maxFailures: number
  /** 間違ったコードを数える時間であり、ロックが続く時間（秒） */
  readonly lockSeconds: number
}

/**
 * ユーザーの 2 段階目がロックされているかを決める。
 *
 * コードは 6 桁なので、試し続ければ当てられる。`lockSeconds` のうちに `maxFailures` 回間違えると、
 * そのうちいちばん古いものが `lockSeconds` たつまで 2 段階目をロックする。その間はどのコードも
 * 見ない（正しいコードも）。`lockSeconds` より前の間違ったコードは、もう数えない。
 *
 * @returns `{ type: 'open' }`、または残りの秒数が付いた `{ type: 'locked', retryAfter }`
 */
export function readSecondFactorLock(input: ReadSecondFactorLockInput) {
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
