import * as z from 'zod'

// ログインは「リフレッシュトークンの系列」。1 回のログインが 1 行で、その下に、そのログインに
// 発行したリフレッシュトークンが順に並ぶ。
//
// 提示されたリフレッシュトークンをどう扱うかを、2 つの段階で表す。どの段階も純粋関数で、選択型を
// 返す。名前の付いたいくつかの場合のうち、ちょうど 1 つである値（`type` がどの場合かを表す）で、
// その場合に存在する値だけを持つ。
//
//   データベースの行                  →   トークンの状態          →   判断
//   （undefined / null は行が無い）       makeRefreshTokenState       readRefreshDecision
//
// 行だけなら、起こらない組み合わせ（トークンの行は無いのに、後継はある）も書ける。状態では
// 書けない。`readRefreshDecision` は 4 つの状態のどれかを受け取るので、規則は実際にある場合に
// 対してだけ書けばよい。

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

const MakeRefreshTokenStateInput = z
  .object({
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
  .meta({ description: '提示されたリフレッシュトークンの状態に名前を付けるための入力' })

/**
 * 署名を検証済みのリフレッシュトークンの状態に、データベースの行から名前を付ける。
 *
 * 行は `undefined` と `null` で表す（ログインが無い、トークンの行が無い、後継が無い）。この関数は
 * それを 4 つの状態のどれかに直す。状態は、その場合に存在する値だけを持つので、次の判断が
 * 「無い値」に出会うことはない。
 *
 * - `loginEnded`: ログインがもう無い（ログアウトした、ユーザーが退会した、前に再利用を検知した）。
 * - `forgotten`: ログインがもうそのトークンを持っていない。ログインが持つのは現在のトークンと
 *   1 つ前のトークンだけなので、このトークンは置き換えられ、後継もさらに置き換えられている。
 * - `replaced`: トークンは `next` に置き換えられた。
 * - `current`: ログインの現在のトークンで、まだ使われていない。
 *
 * @param input.family - トークンが属するログイン（`expiresAt`・`token`・`next`）。もう無ければ
 * undefined
 * @returns `{ type }`。`loginEnded` 以外は `familyExpiresAt`、`replaced` は `next`、`current` は
 * `expiresAt` も持つ
 * @example
 * // 現在のトークンで未使用
 * makeRefreshTokenState({
 *   family: {
 *     expiresAt: new Date('2026-12-31T00:00:00.000Z'),
 *     token: { expiresAt: new Date('2026-12-08T00:00:00.000Z') },
 *     next: null,
 *   },
 * })
 * // => { type: 'current', familyExpiresAt: 2026-12-31T00:00:00.000Z, expiresAt: 2026-12-08T00:00:00.000Z }
 * @example
 * // ログインがもう無い
 * makeRefreshTokenState({ family: undefined })
 * // => { type: 'loginEnded' }
 */
export const makeRefreshTokenState = (input: z.infer<typeof MakeRefreshTokenStateInput>) => {
  const { family } = input
  if (family === undefined) return { type: 'loginEnded' } as const
  if (family.token === null) {
    return { type: 'forgotten', familyExpiresAt: family.expiresAt } as const
  }
  if (family.next !== null) {
    return { type: 'replaced', familyExpiresAt: family.expiresAt, next: family.next } as const
  }
  return {
    type: 'current',
    familyExpiresAt: family.expiresAt,
    expiresAt: family.token.expiresAt,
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
    state: z
      .discriminatedUnion('type', [
        z
          .object({
            type: z
              .literal('loginEnded')
              .meta({ description: 'ほかの状態と見分けるための値', example: 'loginEnded' }),
          })
          .readonly()
          .meta({
            description:
              'ログインがもう無い（ログアウトした、ユーザーが退会した、前に再利用を検知した）',
          }),
        z
          .object({
            type: z
              .literal('forgotten')
              .meta({ description: 'ほかの状態と見分けるための値', example: 'forgotten' }),
            familyExpiresAt: z.date().meta({ description: 'ログイン（系列）の有効期限' }),
          })
          .readonly()
          .meta({
            description:
              'ログインがもうトークンを持っていない（置き換えられ、後継もさらに置き換えられた）',
          }),
        z
          .object({
            type: z
              .literal('replaced')
              .meta({ description: 'ほかの状態と見分けるための値', example: 'replaced' }),
            familyExpiresAt: z.date().meta({ description: 'ログイン（系列）の有効期限' }),
            next: z
              .object({
                tokenId: z
                  .string()
                  .meta({ description: 'トークンの ID', example: 'jt9a2b3c4d5e6f7g8h9i0j1k' }),
                createdAt: z.date().meta({ description: '発行時刻' }),
                expiresAt: z.date().meta({ description: '有効期限' }),
              })
              .readonly()
              .meta({ description: '提示されたトークンを置き換えたトークン' }),
          })
          .readonly()
          .meta({ description: 'トークンは `next` に置き換えられた' }),
        z
          .object({
            type: z
              .literal('current')
              .meta({ description: 'ほかの状態と見分けるための値', example: 'current' }),
            familyExpiresAt: z.date().meta({ description: 'ログイン（系列）の有効期限' }),
            expiresAt: z.date().meta({ description: '提示されたトークンの有効期限' }),
          })
          .readonly()
          .meta({
            description: 'ログインの現在のトークンで、まだ使われていない',
          }),
      ])
      .meta({
        description:
          '提示されたトークンの状態。4 つのうちのどれか（`makeRefreshTokenState` が返すもの）',
      }),
  })
  .readonly()
  .meta({ description: '提示されたリフレッシュトークンをどう扱うかを決めるための入力' })

/**
 * 署名を検証済みのリフレッシュトークンをどう扱うかを、その状態から判断する。usecase は答えに従って
 * 動く。
 *
 * - `revoked`: ログインがもう無い（ログアウトした、退会した、または以前に再利用を検知した）。
 * - `expired`: ログインまたはトークンの期限が切れている。
 * - `rotate`: 現在のトークンで、未使用。`expiresAt`（ログイン自体の期限を超えない）に切れる新しい
 *   トークンに置き換える。
 * - `grace`: 直前（`grace` 秒以内）に置き換えられたトークン。同時に送られたリクエストは同じ
 *   トークンを持っているので、リプレイではない。もう一度ローテーションはせず、後継のトークン
 *   （`next`）を返す。
 * - `reuse`: 置き換えられてから時間がたっている、または後継まで置き換えられている（ログインがもう
 *   持っていない）。使用済みのトークンがまた提示されたので、コピーされている。盗んだ者とユーザーを
 *   見分けられないので、ログインを失効させなければならない。
 *
 * @param input.now - 現在時刻
 * @param input.maxAge - 未使用のリフレッシュトークンの有効期間（秒）
 * @param input.grace - 置き換えられたトークンに、後継のトークンを返す猶予（秒）
 * @param input.state - 提示されたトークンの状態（`loginEnded`・`forgotten`・`replaced`・
 * `current` のどれか）
 * @returns `{ type }`。`rotate` なら `expiresAt`、`grace` なら `next` が付く
 * @example
 * // 現在のトークンで未使用: ローテーションする
 * readRefreshDecision({
 *   now: new Date('2026-12-02T00:00:00.000Z'),
 *   maxAge: 60 * 60 * 24 * 7,
 *   grace: 30,
 *   state: {
 *     type: 'current',
 *     familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
 *     expiresAt: new Date('2026-12-08T00:00:00.000Z'),
 *   },
 * })
 * // => { type: 'rotate', expiresAt: 2026-12-09T00:00:00.000Z }
 * @example
 * // 5 分前に置き換えられたトークンがまた提示された: 再利用
 * readRefreshDecision({
 *   now: new Date('2026-12-02T00:05:00.000Z'),
 *   maxAge: 60 * 60 * 24 * 7,
 *   grace: 30,
 *   state: {
 *     type: 'replaced',
 *     familyExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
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
  const { state } = input
  const now = input.now.getTime()
  if (state.type === 'loginEnded') return { type: 'revoked' } as const
  // 期限に達したログインは、トークンがどうなっていても終わり。
  if (state.familyExpiresAt.getTime() <= now) return { type: 'expired' } as const
  if (state.type === 'forgotten') return { type: 'reuse' } as const
  if (state.type === 'replaced') {
    return now - state.next.createdAt.getTime() <= input.grace * 1000
      ? ({ type: 'grace', next: state.next } as const)
      : ({ type: 'reuse' } as const)
  }
  if (state.expiresAt.getTime() <= now) return { type: 'expired' } as const
  return {
    type: 'rotate',
    expiresAt: new Date(Math.min(now + input.maxAge * 1000, state.familyExpiresAt.getTime())),
  } as const
}
