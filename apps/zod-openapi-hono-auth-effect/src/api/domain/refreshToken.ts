import * as z from 'zod'

const MakeRefreshTokenFamilyExpiryInput = z
  .object({
    now: z.date().meta({ description: '現在時刻（ログインした時刻）' }),
    maxAge: z
      .number()
      .meta({ description: '未使用のリフレッシュトークンの有効期間（秒）', example: 604800 }),
    familyMaxAge: z
      .number()
      .meta({ description: 'ログイン（系列）の有効期間（秒）', example: 2592000 }),
  })
  .readonly()
  .meta({
    description: '新しいログインと、その最初のリフレッシュトークンの有効期限を決めるための入力',
  })

/**
 * 新しいログイン（リフレッシュトークンの系列）と、その最初のリフレッシュトークンの期限を決める。
 *
 * 系列はログインから一定時間で切れ、ローテーションしても延びない。リフレッシュトークンは
 * 使われないままだとそれより早く切れる。つまり、放置されたログインは使われているログインより早く
 * 終わる。
 *
 * @param input.now - 現在時刻（ログインした時刻）
 * @param input.maxAge - 未使用のリフレッシュトークンの有効期間（秒）
 * @param input.familyMaxAge - ログイン（系列）の有効期間（秒）
 * @returns `familyExpiresAt`（ログインが終わる時刻）と `expiresAt`（最初のトークンの期限。系列の
 * 期限を超えない）
 * @example
 * makeRefreshTokenFamilyExpiry({
 *   now: new Date('2026-12-01T00:00:00.000Z'),
 *   maxAge: 60 * 60 * 24 * 7,
 *   familyMaxAge: 60 * 60 * 24 * 30,
 * })
 * // => { familyExpiresAt: 2026-12-31T00:00:00.000Z, expiresAt: 2026-12-08T00:00:00.000Z }
 */
export const makeRefreshTokenFamilyExpiry = (
  input: z.infer<typeof MakeRefreshTokenFamilyExpiryInput>,
) => {
  const familyExpiresAt = new Date(input.now.getTime() + input.familyMaxAge * 1000)
  return {
    familyExpiresAt,
    expiresAt: new Date(
      Math.min(input.now.getTime() + input.maxAge * 1000, familyExpiresAt.getTime()),
    ),
  } as const
}

const ReadRefreshDecisionInput = z
  .object({
    now: z.date().meta({ description: '現在時刻' }),
    maxAge: z
      .number()
      .meta({ description: '未使用のリフレッシュトークンの有効期間（秒）', example: 604800 }),
    grace: z.number().meta({
      description: '置き換えられたばかりのトークンに、後継のトークンを返し続ける時間（秒）',
      example: 30,
    }),
    family: z
      .object({
        expiresAt: z.date().meta({ description: 'ログイン（系列）の有効期限' }),
        token: z
          .object({ expiresAt: z.date().meta({ description: '提示されたトークンの有効期限' }) })
          .readonly()
          .nullable()
          .meta({
            description:
              '提示されたトークンの行。系列がもう持っていなければ null（置き換えられ、後継もさらに置き換えられた）',
          }),
        next: z
          .object({
            tokenId: z
              .string()
              .meta({ description: 'トークンの ID', example: 'jt9a2b3c4d5e6f7g8h9i0j1k' }),
            createdAt: z.date().meta({ description: '発行時刻' }),
            expiresAt: z.date().meta({ description: '有効期限' }),
          })
          .readonly()
          .nullable()
          .meta({
            description: '提示されたトークンを置き換えたトークン。まだ使われていなければ null',
          }),
      })
      .readonly()
      .optional()
      .meta({
        description:
          '提示されたトークンが属するログイン（データベースにあるもの）。ログインがもう無ければ undefined',
      }),
  })
  .readonly()
  .meta({ description: '提示されたリフレッシュトークンをどう扱うかを決めるための入力' })

/**
 * 署名を検証済みのリフレッシュトークンをどう扱うかを、データベースにあるログインの状態から決める。
 * usecase はこの答えに従って動く。
 *
 * - `revoked`: ログインがもう無い（ログアウトした、退会した、または以前に再利用を検知した）。
 * - `expired`: ログインまたはトークンの期限が切れている。
 * - `rotate`: 現在のトークンで、未使用。`expiresAt`（ログイン自体の期限を超えない）に切れる新しい
 *   トークンに置き換える。
 * - `grace`: 直前（`grace` 秒以内）に置き換えられたトークン。同時に送られたリクエストは同じ
 *   トークンを持っているので、リプレイではない。もう一度ローテーションはせず、後継のトークン
 *   （`next`）を返す。
 * - `reuse`: 置き換えられてから時間がたっている、またはその後継まで置き換えられている（系列がもう
 *   行を保持していない）。使用済みのトークンがまた提示されたので、コピーされている。盗んだ者と
 *   ユーザーを見分けられないので、ログインを失効させなければならない。
 *
 * @param input.now - 現在時刻
 * @param input.maxAge - 未使用のリフレッシュトークンの有効期間（秒）
 * @param input.grace - 置き換えられたトークンに、後継のトークンを返す猶予（秒）
 * @param input.family - トークンが属するログイン（`expiresAt`・`token`・`next`）。もう無ければ
 * undefined
 * @returns `{ type }`。`rotate` なら `expiresAt`、`grace` なら `next` が付く
 * @example
 * // 現在のトークンで未使用: ローテーションする
 * readRefreshDecision({
 *   now: new Date('2026-12-02T00:00:00.000Z'),
 *   maxAge: 60 * 60 * 24 * 7,
 *   grace: 30,
 *   family: {
 *     expiresAt: new Date('2026-12-31T00:00:00.000Z'),
 *     token: { expiresAt: new Date('2026-12-08T00:00:00.000Z') },
 *     next: null,
 *   },
 * })
 * // => { type: 'rotate', expiresAt: 2026-12-09T00:00:00.000Z }
 * @example
 * // 5 分前に置き換えられたトークンがまた提示された: 再利用
 * readRefreshDecision({
 *   now: new Date('2026-12-02T00:05:00.000Z'),
 *   maxAge: 60 * 60 * 24 * 7,
 *   grace: 30,
 *   family: {
 *     expiresAt: new Date('2026-12-31T00:00:00.000Z'),
 *     token: { expiresAt: new Date('2026-12-08T00:00:00.000Z') },
 *     next: {
 *       tokenId: 'jt9a2b3c4d5e6f7g8h9i0j1k',
 *       createdAt: new Date('2026-12-02T00:00:00.000Z'),
 *       expiresAt: new Date('2026-12-09T00:00:00.000Z'),
 *     },
 *   },
 * })
 * // => { type: 'reuse' }
 */
export const readRefreshDecision = (input: z.infer<typeof ReadRefreshDecisionInput>) => {
  const { now, family } = input
  if (family === undefined) return { type: 'revoked' } as const
  if (family.expiresAt.getTime() <= now.getTime()) return { type: 'expired' } as const
  if (family.token === null) return { type: 'reuse' } as const
  if (family.next !== null) {
    return now.getTime() - family.next.createdAt.getTime() <= input.grace * 1000
      ? ({ type: 'grace', next: family.next } as const)
      : ({ type: 'reuse' } as const)
  }
  if (family.token.expiresAt.getTime() <= now.getTime()) return { type: 'expired' } as const
  return {
    type: 'rotate',
    expiresAt: new Date(Math.min(now.getTime() + input.maxAge * 1000, family.expiresAt.getTime())),
  } as const
}
