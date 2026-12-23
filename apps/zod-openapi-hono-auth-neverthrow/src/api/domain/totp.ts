import * as z from 'zod'

// 2 段階認証を 4 つの純粋関数で表す。どれも選択型を返す。名前の付いたいくつかの場合のうち、ちょうど
// 1 つである値（`type` がどの場合かを表す）で、その場合に存在する値だけを持つ。
//
//   データベースにあるユーザーの設定    →   pending / none            readTotpSetup
//   1 段階目を通ったユーザー            →   logIn / askSecondFactor   readFirstStepDecision
//   データベースにある 2 段階目の記録   →   off / locked / open       makeSecondFactorState
//   2 段階目で入力されたもの            →   totp / recovery           readSecondFactorCode
//
// 行だけなら、使ってはいけない値も書ける（期限の切れた設定、2 段階目がロックされている間の秘密）。
// 選択型では書けない。確かめる設定の秘密は `pending` だけ、認証アプリのコードと照らし合わせる秘密は
// `open` だけが持つ。usecase は、確かめてよい場合から秘密を取り出す。`type` を見るまでは、コードを
// 確かめるものが無い。

const ReadTotpSetupInput = z
  .object({
    tmp: z
      .object({
        encryptedSecret: z.string().meta({
          description: '設定の、暗号化した TOTP の秘密（JWE）',
          example:
            'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..MTIzNDU2Nzg5MDEy.Y2lwaGVydGV4dA.dGFnMTIzNDU2Nzg5MDEyMzQ',
        }),
        expiresAt: z.date().meta({ description: '設定の有効期限' }),
      })
      .readonly()
      .optional()
      .meta({
        description: 'ユーザーが始めた設定（データベースにあるもの）。無ければ undefined',
      }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: '2 段階認証の設定を確かめられるかどうかを答えるための入力' })

/**
 * 確かめられる 2 段階認証の設定がユーザーにあるかどうかを答える。
 *
 * 設定は、秘密を発行してから期限が切れるまで `pending`。始めていない設定と期限の切れた設定は、
 * どちらも同じ `none`。どちらの場合も始め直し、新しい秘密を受け取る。秘密を持つのは
 * `pending` だけなので、期限が切れた後は、コードを確かめる相手が無い。
 *
 * @param input.tmp - ユーザーが始めた設定（`encryptedSecret`・`expiresAt`）。無ければ undefined
 * @param input.now - 現在時刻
 * @returns `pending`（設定を確かめるコードと照らし合わせる `encryptedSecret` を持つ）か `none`
 * @example
 * readTotpSetup({
 *   tmp: { encryptedSecret, expiresAt: new Date('2026-12-01T00:10:00.000Z') },
 *   now: new Date('2026-12-01T00:05:00.000Z'),
 * })
 * // => { type: 'pending', encryptedSecret }
 * @example
 * // 期限切れ、または始めていない
 * readTotpSetup({ tmp: undefined, now: new Date('2026-12-01T00:05:00.000Z') })
 * // => { type: 'none' }
 */
export const readTotpSetup = (input: z.infer<typeof ReadTotpSetupInput>) => {
  const { tmp, now } = input
  if (tmp === undefined || tmp.expiresAt.getTime() <= now.getTime()) {
    return { type: 'none' } as const
  }
  return { type: 'pending', encryptedSecret: tmp.encryptedSecret } as const
}

const ReadFirstStepDecisionInput = z
  .object({
    user: z
      .object({
        id: z.string().meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
        name: z.string().meta({ description: '表示名', example: 'Taro Yamada' }),
        email: z.string().meta({ description: 'メールアドレス', example: 'taro@example.com' }),
        totpEnabled: z.boolean().meta({ description: '2 段階認証が有効かどうか', example: false }),
      })
      .readonly()
      .meta({ description: '1 段階目を通ったユーザー（データベースにあるもの）' }),
  })
  .readonly()
  .meta({ description: 'ログインの 1 段階目の先を判断するための入力' })

/**
 * ログインの 1 段階目の先を判断する。ログインさせるか、2 段階目を求めるか。
 *
 * | 2 段階認証 | 判断              |
 * | ---------- | ----------------- |
 * | 無効       | `logIn`           |
 * | 有効       | `askSecondFactor` |
 *
 * どのログインも従う規則で、書いてあるのはここだけ。1 段階目は、パスワード・GitHub・Google
 * （`readPasswordLoginDecision` と `readOauthLoginDecision` は、1 段階目を通ったユーザーにはこの
 * 判断で答える）か、プロバイダーでの初回ログインの登録。
 *
 * `user` を持つのは `logIn` だけで、その `totpEnabled` はいつも `false`。`id`・`name`・`email`・
 * `totpEnabled` だけでできていて、行が持つほかのもの（パスワードのハッシュ）は含めない。
 * `askSecondFactor` がユーザーについて持つのは `userId` だけ。2 段階目がまだ残っている。
 *
 * @param input.user - 1 段階目を通ったユーザー
 * @returns `logIn`（`user`（`id` / `name` / `email` / `totpEnabled: false`）を持つ）か
 * `askSecondFactor`（`userId` を持つ）
 * @example
 * readFirstStepDecision({ user: { id, name, email, totpEnabled: false } })
 * // => { type: 'logIn', user: { id, name, email, totpEnabled: false } }
 * @example
 * readFirstStepDecision({ user: { id, name, email, totpEnabled: true } })
 * // => { type: 'askSecondFactor', userId: id }
 */
export const readFirstStepDecision = (input: z.infer<typeof ReadFirstStepDecisionInput>) => {
  const { user } = input
  if (user.totpEnabled) return { type: 'askSecondFactor', userId: user.id } as const
  return {
    type: 'logIn',
    user: { id: user.id, name: user.name, email: user.email, totpEnabled: false },
  } as const
}

const MakeSecondFactorStateInput = z
  .object({
    factor: z
      .object({
        encryptedSecret: z.string().meta({
          description: '暗号化したユーザーの TOTP の秘密（JWE）',
          example:
            'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..MTIzNDU2Nzg5MDEy.Y2lwaGVydGV4dA.dGFnMTIzNDU2Nzg5MDEyMzQ',
        }),
        lastCounter: z.number().optional().meta({
          description: '最後に受け付けたコードの時間ステップ。まだ無ければ undefined',
          example: 59190720,
        }),
        failedAt: z
          .array(z.date().meta({ description: '間違ったコードが入力された時刻（1 回分）' }))
          .readonly()
          .meta({ description: 'そのユーザーの間違ったコードが入力された時刻（順不同）' }),
      })
      .readonly()
      .optional()
      .meta({
        description:
          'ユーザーの 2 段階目を確かめるのに使うもの（データベースにあるもの）。2 段階認証が無効なら undefined',
      }),
    now: z.date().meta({ description: '現在時刻' }),
    maxFailures: z
      .number()
      .meta({ description: '2 段階目をロックする、間違ったコードの回数', example: 5 }),
    lockSeconds: z.number().meta({
      description: '間違ったコードを数える時間であり、ロックが続く時間（秒）',
      example: 900,
    }),
  })
  .readonly()
  .meta({ description: 'ユーザーの 2 段階目の状態に名前を付けるための入力' })

/**
 * ユーザーの 2 段階目の状態に、データベースにあるものから名前を付ける。
 *
 * - `off`: 2 段階認証が無効。通る 2 段階目が無い。
 * - `locked`: 間違ったコードが多すぎる。コードは 6 桁なので、試し続ければ当てられる。
 *   `lockSeconds` のうちに `maxFailures` 回間違えると、その中でいちばん古いものから
 *   `lockSeconds` がたつまで 2 段階目をロックする。その間は、正しいコードも含めて何も見ない。
 *   `lockSeconds` より前の間違ったコードは、もう数えない。
 * - `open`: コードを確かめてよい。
 *
 * 秘密と、最後に受け付けたコードの時間ステップを持つのは `open` だけ。2 段階目がロックされている
 * 間は、コードと照らし合わせる秘密が無い。
 *
 * @param input.factor - 2 段階目を確かめるのに使うもの（`encryptedSecret`・`lastCounter`・
 * `failedAt`）。2 段階認証が無効なら undefined
 * @param input.now - 現在時刻
 * @param input.maxFailures - 2 段階目をロックする、間違ったコードの回数
 * @param input.lockSeconds - 間違ったコードを数える時間であり、ロックが続く時間（秒）
 * @returns `off`、`locked`（残りの秒数 `retryAfter` を持つ）、`open`（`encryptedSecret` と
 * `lastCounter` を持つ）のどれか
 * @example
 * // 直近 15 分に間違ったコードが 5 回: いちばん古いものから 15 分たつまでロック
 * makeSecondFactorState({
 *   factor: {
 *     encryptedSecret,
 *     lastCounter: 59190720,
 *     failedAt: [
 *       new Date('2026-12-01T00:00:00.000Z'),
 *       new Date('2026-12-01T00:01:00.000Z'),
 *       new Date('2026-12-01T00:02:00.000Z'),
 *       new Date('2026-12-01T00:03:00.000Z'),
 *       new Date('2026-12-01T00:04:00.000Z'),
 *     ],
 *   },
 *   now: new Date('2026-12-01T00:10:00.000Z'),
 *   maxFailures: 5,
 *   lockSeconds: 900,
 * })
 * // => { type: 'locked', retryAfter: 300 }
 * @example
 * makeSecondFactorState({
 *   factor: { encryptedSecret, lastCounter: 59190720, failedAt: [] },
 *   now: new Date('2026-12-01T00:10:00.000Z'),
 *   maxFailures: 5,
 *   lockSeconds: 900,
 * })
 * // => { type: 'open', encryptedSecret, lastCounter: 59190720 }
 * @example
 * makeSecondFactorState({
 *   factor: undefined,
 *   now: new Date('2026-12-01T00:10:00.000Z'),
 *   maxFailures: 5,
 *   lockSeconds: 900,
 * })
 * // => { type: 'off' }
 */
export const makeSecondFactorState = (input: z.infer<typeof MakeSecondFactorStateInput>) => {
  const { factor, now } = input
  if (factor === undefined) return { type: 'off' } as const
  const lockMilliseconds = input.lockSeconds * 1000
  const counted = factor.failedAt
    .map((failed) => failed.getTime())
    .filter((failed) => failed > now.getTime() - lockMilliseconds)
    .toSorted((a, b) => b - a)
  // `maxFailures` 回目になった間違ったコード。これが数えられなくなったときに、ロックが終わる。
  const locking = counted.at(input.maxFailures - 1)
  if (locking !== undefined) {
    return {
      type: 'locked',
      retryAfter: Math.ceil((locking + lockMilliseconds - now.getTime()) / 1000),
    } as const
  }
  return {
    type: 'open',
    encryptedSecret: factor.encryptedSecret,
    lastCounter: factor.lastCounter,
  } as const
}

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
 * @returns `totp` か `recovery`。どちらも `code` を持つ
 * @example
 * readSecondFactorCode({ code: '492039' })
 * // => { type: 'totp', code: '492039' }
 * @example
 * readSecondFactorCode({ code: 'JBSW-Y3DP-EHPK-3PXP' })
 * // => { type: 'recovery', code: 'JBSW-Y3DP-EHPK-3PXP' }
 */
export const readSecondFactorCode = (input: z.infer<typeof ReadSecondFactorCodeInput>) => {
  if (/^\d{6}$/u.test(input.code)) {
    return { type: 'totp', code: input.code } as const
  }
  return { type: 'recovery', code: input.code } as const
}
