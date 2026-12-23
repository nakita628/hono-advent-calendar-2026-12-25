type MakeRefreshTokenFamilyExpiryInput = {
  /** 現在時刻（ログインした時刻） */
  readonly now: Date
  /** 未使用のリフレッシュトークンの有効期間（秒） */
  readonly maxAge: number
  /** ログイン（系列）の有効期間（秒） */
  readonly familyMaxAge: number
}

/**
 * 新しいログイン（リフレッシュトークンの系列）と、その最初のリフレッシュトークンの期限を決める。
 *
 * 系列はログインから一定時間で切れ、ローテーションしても延びない。リフレッシュトークンは
 * 使われないままだとそれより早く切れる。つまり、放置されたログインは使われているログインより
 * 早く終わる。
 *
 * @returns `familyExpiresAt`（ログインが終わる時刻）と `expiresAt`（最初のトークンの期限。
 *   系列の期限を超えない）
 */
export function makeRefreshTokenFamilyExpiry(input: MakeRefreshTokenFamilyExpiryInput) {
  const familyExpiresAt = new Date(input.now.getTime() + input.familyMaxAge * 1000)
  return {
    familyExpiresAt,
    expiresAt: new Date(
      Math.min(input.now.getTime() + input.maxAge * 1000, familyExpiresAt.getTime()),
    ),
  }
}

type ReadRefreshDecisionInput = {
  /** 現在時刻 */
  readonly now: Date
  /** 未使用のリフレッシュトークンの有効期間（秒） */
  readonly maxAge: number
  /** 置き換えられた直後のトークンに、後継のトークンを返す猶予（秒） */
  readonly grace: number
  /** 提示されたトークンが属するログイン（データベース上の状態）。ログインが無ければ undefined */
  readonly family:
    | {
        /** ログイン（系列）の期限 */
        readonly expiresAt: Date
        /** 提示されたトークンの行。系列がもう保持していなければ null（置き換えられ、さらに置き換えられた） */
        readonly token: { readonly expiresAt: Date } | null
        /** 提示されたトークンを置き換えたトークン。まだ未使用なら null */
        readonly next: {
          readonly tokenId: string
          readonly createdAt: Date
          readonly expiresAt: Date
        } | null
      }
    | undefined
}

/**
 * 署名を検証済みのリフレッシュトークンをどう扱うかを、データベースにあるログインの状態から
 * 決める。usecase はこの答えに従って動く。
 *
 * - `revoked`: ログインがもう無い（ログアウトした、退会した、または以前に再利用を検知した）。
 * - `expired`: ログインまたはトークンの期限が切れている。
 * - `rotate`: 現在のトークンで、未使用。`expiresAt`（ログイン自体の期限を超えない）に切れる
 *   新しいトークンに置き換える。
 * - `grace`: 直前（`grace` 秒以内）に置き換えられたトークン。同時に送られたリクエストは同じ
 *   トークンを持っているので、リプレイではない。もう一度ローテーションはせず、後継の
 *   トークン（`next`）を返す。
 * - `reuse`: 置き換えられてから時間がたっている、またはその後継まで置き換えられている（系列が
 *   もう行を保持していない）。使用済みのトークンがまた提示されたので、コピーされている。
 *   盗んだ者とユーザーを見分けられないので、ログインを失効させなければならない。
 *
 * @returns `{ type }`。`rotate` なら `expiresAt`、`grace` なら `next` が付く
 */
export function readRefreshDecision(input: ReadRefreshDecisionInput) {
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
