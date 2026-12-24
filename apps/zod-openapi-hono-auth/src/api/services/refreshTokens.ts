import { createId } from '@paralleldrive/cuid2'
import { and, desc, eq, gt, inArray, isNull, ne } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'

import { DatabaseError, ForeignKeyConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import { userRefreshToken, userRefreshTokenFamily } from '@/db'

// user_refresh_token の自己結合: 提示されたトークンを置き換えたトークンと、置き換える側から見た
// 提示されたトークン。
const nextToken = alias(userRefreshToken, 'next_token')
const previousToken = alias(userRefreshToken, 'previous_token')

type CreateRefreshTokenFamilyInput = {
  /** ログインするユーザーの ID */
  readonly userId: string
  /** ログインに使ったブラウザの User-Agent。送ってこなければ undefined */
  readonly userAgent: string | undefined
  /** 現在時刻（ログインした時刻） */
  readonly now: Date
  /** ログイン（系列）の有効期限 */
  readonly familyExpiresAt: Date
  /** 最初のリフレッシュトークンの有効期限 */
  readonly expiresAt: Date
}

/**
 * ログインを始める。リフレッシュトークンの系列と最初のトークンを 1 つの batch
 * （1 トランザクション）で挿入する。トークン自体は保存しない。呼び出し側が、2 つの行を指す JWT に
 * 署名する（`sid` が系列、`jti` がトークン）。期限の切れた系列は、日次の処理
 * （`deleteStaleRows`）が消す。
 *
 * @returns `familyId` と最初のトークン（`tokenId` / `createdAt` / `expiresAt`）
 * @throws DatabaseError
 */
export async function createRefreshTokenFamily(input: CreateRefreshTokenFamilyInput) {
  const familyId = createId()
  const tokenId = createId()
  try {
    await db.batch([
      db.insert(userRefreshTokenFamily).values({
        id: familyId,
        userId: input.userId,
        userAgent: input.userAgent,
        expiresAt: input.familyExpiresAt,
        createdAt: input.now,
      }),
      db.insert(userRefreshToken).values({
        id: tokenId,
        familyId,
        expiresAt: input.expiresAt,
        createdAt: input.now,
      }),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
  return { familyId, tokenId, createdAt: input.now, expiresAt: input.expiresAt }
}

type ReadRefreshTokenFamilyInput = {
  /** ユーザーの ID（リフレッシュトークンの `sub`） */
  readonly userId: string
  /** ログインの ID（リフレッシュトークンの `sid`） */
  readonly familyId: string
  /** 提示されたトークンの ID（リフレッシュトークンの `jti`） */
  readonly tokenId: string
}

/**
 * 検証済みのリフレッシュトークンが属するログインを、データベースがそのトークンについて
 * 知っていること（トークン自身の行と、それを置き換えたトークンの行）とともに読む。
 *
 * 3 つの ID はトークンのクレームから取り、すべて一致しなければならない。系列があるのに
 * トークンの行が無いのは、そのトークンが置き換えられ、後継もさらに置き換えられたとき。
 * 系列は現在のトークンと 1 つ前のトークンしか持たない。
 *
 * @returns 系列の `expiresAt`、`token`（行が無ければ null）、`next`（トークンが未使用なら null）。
 *   ログインが無ければ undefined
 * @throws DatabaseError
 */
export async function readRefreshTokenFamily(input: ReadRefreshTokenFamilyInput) {
  try {
    const rows = await db
      .select({
        expiresAt: userRefreshTokenFamily.expiresAt,
        token: { expiresAt: userRefreshToken.expiresAt },
        next: {
          tokenId: nextToken.id,
          createdAt: nextToken.createdAt,
          expiresAt: nextToken.expiresAt,
        },
      })
      .from(userRefreshTokenFamily)
      .leftJoin(
        userRefreshToken,
        and(
          eq(userRefreshToken.id, input.tokenId),
          eq(userRefreshToken.familyId, userRefreshTokenFamily.id),
        ),
      )
      .leftJoin(nextToken, eq(nextToken.previousTokenId, userRefreshToken.id))
      .where(
        and(
          eq(userRefreshTokenFamily.id, input.familyId),
          eq(userRefreshTokenFamily.userId, input.userId),
        ),
      )
      .limit(1)
    return rows.at(0)
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type ReadRefreshTokenFamiliesInput = {
  /** ユーザーの ID */
  readonly userId: string
  /** 現在時刻 */
  readonly now: Date
}

/**
 * ユーザーの、いま続いているログインを、最後に使った順に読む。
 *
 * 続いているかどうかは、更新のとき（`readRefreshDecision`）と同じ条件で決まる。ログインにも、まだ
 * 置き換えていないトークンにも、期限が残っていること。そのトークンは最後の更新で発行したものなので、
 * 発行した日時がログインを最後に使った日時になる。アクセストークンの期限が 5 分なので、使っている間の
 * ずれも 5 分まで。
 *
 * @returns ログインの配列（`familyId` / `userAgent` / `createdAt` / `lastUsedAt`）
 * @throws DatabaseError
 */
export async function readRefreshTokenFamilies(input: ReadRefreshTokenFamiliesInput) {
  try {
    return await db
      .select({
        familyId: userRefreshTokenFamily.id,
        userAgent: userRefreshTokenFamily.userAgent,
        createdAt: userRefreshTokenFamily.createdAt,
        lastUsedAt: userRefreshToken.createdAt,
      })
      .from(userRefreshTokenFamily)
      .innerJoin(userRefreshToken, eq(userRefreshToken.familyId, userRefreshTokenFamily.id))
      .leftJoin(nextToken, eq(nextToken.previousTokenId, userRefreshToken.id))
      .where(
        and(
          eq(userRefreshTokenFamily.userId, input.userId),
          gt(userRefreshTokenFamily.expiresAt, input.now),
          gt(userRefreshToken.expiresAt, input.now),
          isNull(nextToken.id),
        ),
      )
      .orderBy(desc(userRefreshToken.createdAt))
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateRotatedRefreshTokenInput = {
  /** ログインの ID（リフレッシュトークンの `sid`） */
  readonly familyId: string
  /** 置き換えるトークンの ID（提示されたリフレッシュトークンの `jti`） */
  readonly previousTokenId: string
  /** 現在時刻 */
  readonly now: Date
  /** 新しいトークンの有効期限 */
  readonly expiresAt: Date
}

/**
 * リフレッシュトークンをローテーションする。置き換えるトークンを挿入し、そのトークンを返す。
 * 1 つの batch（1 トランザクション）で次の 3 つを行う。
 *
 * 1. `previousTokenId` が置き換えられる側を指す新しいトークンを挿入する。この列は一意なので、
 *    トークンは 1 度しか置き換えられない。別のリクエストが一瞬早く置き換えていれば、この挿入は
 *    何もしない（`ON CONFLICT DO NOTHING`）。
 * 2. 置き換えられる側がかつて置き換えたトークンを削除する。2 世代前でもう要らないので、系列が
 *    持つ行は 2 つまでになる。
 * 3. 提示されたトークンを置き換えるトークンを読む。手順 1 の行か、別のリクエストが挿入した行。
 *    競合したリクエストは同じトークンを受け取る。
 *
 * @returns 置き換えるトークン（`tokenId` / `createdAt` / `expiresAt`）。見つからなければ undefined
 * @throws ForeignKeyConstraintError その間にログインが削除されたとき。それ以外は DatabaseError
 */
export async function createRotatedRefreshToken(input: CreateRotatedRefreshTokenInput) {
  const tokenId = createId()
  try {
    const results = await db.batch([
      db
        .insert(userRefreshToken)
        .values({
          id: tokenId,
          familyId: input.familyId,
          previousTokenId: input.previousTokenId,
          expiresAt: input.expiresAt,
          createdAt: input.now,
        })
        .onConflictDoNothing({ target: userRefreshToken.previousTokenId }),
      db
        .delete(userRefreshToken)
        .where(
          inArray(
            userRefreshToken.id,
            db
              .select({ id: previousToken.previousTokenId })
              .from(previousToken)
              .where(eq(previousToken.id, input.previousTokenId)),
          ),
        ),
      db
        .select({
          tokenId: userRefreshToken.id,
          createdAt: userRefreshToken.createdAt,
          expiresAt: userRefreshToken.expiresAt,
        })
        .from(userRefreshToken)
        .where(eq(userRefreshToken.previousTokenId, input.previousTokenId))
        .limit(1),
    ])
    return results[2].at(0)
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('FOREIGN KEY constraint failed')) {
      throw new ForeignKeyConstraintError({ cause })
    }
    throw new DatabaseError({ cause })
  }
}

type DeleteRefreshTokenFamilyInput = {
  /** ログインの持ち主の ID */
  readonly userId: string
  /** 終わらせるログインの ID（トークンの `sid`） */
  readonly familyId: string
}

/**
 * ログインを終える。リフレッシュトークンの系列を削除する。トークンも一緒に消える
 * （`ON DELETE CASCADE`）ので、そのログインのリフレッシュトークンは二度と使えない。すでに無い系列の
 * 削除はエラーにしない。ほかのユーザーの系列は、ID を知っていても消せない。
 *
 * @throws DatabaseError
 */
export async function deleteRefreshTokenFamily(input: DeleteRefreshTokenFamilyInput) {
  try {
    await db
      .delete(userRefreshTokenFamily)
      .where(
        and(
          eq(userRefreshTokenFamily.id, input.familyId),
          eq(userRefreshTokenFamily.userId, input.userId),
        ),
      )
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type DeleteOtherRefreshTokenFamiliesInput = {
  /** ログインの持ち主の ID */
  readonly userId: string
  /** 残すログインの ID（トークンの `sid`） */
  readonly familyId: string
}

/**
 * 1 つを残して、ユーザーのほかのログインをすべて終える。
 *
 * @throws DatabaseError
 */
export async function deleteOtherRefreshTokenFamilies(input: DeleteOtherRefreshTokenFamiliesInput) {
  try {
    await db
      .delete(userRefreshTokenFamily)
      .where(
        and(
          ne(userRefreshTokenFamily.id, input.familyId),
          eq(userRefreshTokenFamily.userId, input.userId),
        ),
      )
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
