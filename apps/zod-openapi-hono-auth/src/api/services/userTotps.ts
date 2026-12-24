import { createId } from '@paralleldrive/cuid2'
import { and, count, desc, eq, gt, lt, lte, sql } from 'drizzle-orm'
import { sha256 } from 'hono/utils/crypto'
import * as z from 'zod'

import { DatabaseError, UniqueConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import { userTotp, userTotpFailure, userTotpRecoveryCode, userTotpTmp, userTotpUse } from '@/db'

// 2 段階認証のテーブル。どれも 1 つの事実だけを持ち、更新する列は無い。
//   user_totp_tmp            発行したが、まだ確かめていない秘密
//   user_totp                確かめ終えた秘密（この行があることが「2 段階認証は有効」を表す）
//   user_totp_use            受け付けたコードの時間ステップ
//   user_totp_failure        間違ったコード
//   user_totp_recovery_code  まだ使われていないリカバリーコード（SHA-256 ハッシュだけ）
//
// リカバリーコードは 80 ビットの乱数なので、パスワードと違って、総当たりに備えた遅いハッシュは
// 要らない。hono の `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では
// 起こらない。起きたら、ハッシュ無しで進めずに投げる。

type ReadSecondFactorInput = {
  /** ユーザー ID */
  readonly userId: string
}

/**
 * ユーザーの 2 段階目を確かめるのに使うものを読む。秘密、最後に受け付けたコードの時間ステップ、
 * 間違ったコードが入力された時刻。3 つの読み取りは 1 往復（D1 の batch）。
 *
 * @returns `encryptedSecret`、`lastCounter`（まだコードを受け付けていなければ undefined）、
 *   `failedAt`。2 段階認証が無効なら undefined
 * @throws DatabaseError
 */
export async function readSecondFactor(input: ReadSecondFactorInput) {
  try {
    const [totps, uses, failures] = await db.batch([
      db
        .select({ encryptedSecret: userTotp.encryptedSecret })
        .from(userTotp)
        .where(eq(userTotp.userId, input.userId))
        .limit(1),
      db
        .select({ counter: userTotpUse.counter })
        .from(userTotpUse)
        .where(eq(userTotpUse.userId, input.userId))
        .orderBy(desc(userTotpUse.counter))
        .limit(1),
      db
        .select({ createdAt: userTotpFailure.createdAt })
        .from(userTotpFailure)
        .where(eq(userTotpFailure.userId, input.userId)),
    ])
    const totp = totps.at(0)
    if (totp === undefined) {
      return undefined
    }
    return {
      encryptedSecret: totp.encryptedSecret,
      lastCounter: uses.at(0)?.counter,
      failedAt: failures.map((failure) => failure.createdAt),
    }
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateTotpTmpInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 暗号化した TOTP の秘密（JWE） */
  readonly encryptedSecret: string
  /** 現在時刻（設定を始めた時刻） */
  readonly now: Date
  /** 設定の有効期限 */
  readonly expiresAt: Date
}

/**
 * 2 段階認証の設定の秘密を、コードで確かめるまで持っておく。ユーザーごとに設定は 1 つ。もう
 * 一度始めると、秘密を置き換える（削除と挿入を 1 トランザクションで行う。D1 の batch）。
 *
 * @throws DatabaseError
 */
export async function createTotpTmp(input: CreateTotpTmpInput) {
  try {
    await db.batch([
      db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
      db.insert(userTotpTmp).values({
        userId: input.userId,
        encryptedSecret: input.encryptedSecret,
        expiresAt: input.expiresAt,
        createdAt: input.now,
      }),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type ReadTotpTmpInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 現在時刻 */
  readonly now: Date
}

/**
 * ユーザーが始めた設定の秘密を読む。期限の切れた設定は見つからない。
 *
 * @returns `encryptedSecret`。進行中の設定が無ければ undefined
 * @throws DatabaseError
 */
export async function readTotpTmp(input: ReadTotpTmpInput) {
  try {
    const rows = await db
      .select({ encryptedSecret: userTotpTmp.encryptedSecret })
      .from(userTotpTmp)
      .where(and(eq(userTotpTmp.userId, input.userId), gt(userTotpTmp.expiresAt, input.now)))
      .limit(1)
    return rows.at(0)
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateTotpInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 設定の、暗号化した TOTP の秘密（JWE） */
  readonly encryptedSecret: string
  /** 設定を確かめたコードの時間ステップ */
  readonly counter: number
  /** 発行するリカバリーコード。保存するのはハッシュだけ */
  readonly recoveryCodes: readonly string[]
  /** 現在時刻 */
  readonly now: Date
}

/**
 * 2 段階認証を有効にする。秘密を `user_totp_tmp` から `user_totp` へ移し、設定を確かめたコードの
 * 時間ステップ（同じコードで後からログインできないようにする）と、リカバリーコードの SHA-256
 * ハッシュを保存する。1 トランザクション（D1 の batch）。
 *
 * `user_totp` はユーザーごとに 1 行。2 つのリクエストが同時に確かめたときは、2 つ目の挿入が
 * 主キーに当たり、2 つ目は何も保存しない。
 *
 * @throws UniqueConstraintError 2 段階認証がすでに有効なとき。それ以外は DatabaseError
 */
export async function createTotp(input: CreateTotpInput) {
  const codeHashes = z
    .array(z.string())
    .parse(await Promise.all(input.recoveryCodes.map((code) => sha256(code))))
  try {
    await db.batch([
      db.insert(userTotp).values({
        userId: input.userId,
        encryptedSecret: input.encryptedSecret,
        createdAt: input.now,
      }),
      db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
      db
        .insert(userTotpUse)
        .values({ userId: input.userId, counter: input.counter, createdAt: input.now }),
      db
        .insert(userTotpRecoveryCode)
        .values(
          codeHashes.map((codeHash) => ({ userId: input.userId, codeHash, createdAt: input.now })),
        ),
    ])
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('UNIQUE constraint failed')) {
      throw new UniqueConstraintError({ cause })
    }
    throw new DatabaseError({ cause })
  }
}

type DeleteTotpInput = {
  /** ユーザー ID */
  readonly userId: string
}

/**
 * 2 段階認証を無効にする。秘密と、それに属するもの（進行中の設定、受け付けた時間ステップ、
 * 間違ったコード、リカバリーコード）をすべて削除する。1 トランザクション（D1 の batch）。
 *
 * @throws DatabaseError
 */
export async function deleteTotp(input: DeleteTotpInput) {
  try {
    await db.batch([
      db.delete(userTotp).where(eq(userTotp.userId, input.userId)),
      db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
      db.delete(userTotpUse).where(eq(userTotpUse.userId, input.userId)),
      db.delete(userTotpFailure).where(eq(userTotpFailure.userId, input.userId)),
      db.delete(userTotpRecoveryCode).where(eq(userTotpRecoveryCode.userId, input.userId)),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type CreateTotpUseInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 受け付けたコードの時間ステップ */
  readonly counter: number
  /** 現在時刻 */
  readonly now: Date
}

/**
 * 受け付けたコードの時間ステップを保存する。コードを 1 回しか使えなくするのは、これ。
 *
 * 同じコードを持った 2 つのリクエストが同時に来ると、どちらもコードを正しいと判定する。決着を
 * 付けるのは一意インデックス `user_totp_use_userId_counter_key` で、2 つ目の挿入が失敗する。
 * そのためには直近の時間ステップの行を残しておく必要があるので、削除するのは 20 ステップ
 * （10 分）より前の行だけ。そこまで古い時間ステップのコードは、とうに受け付ける範囲の外に
 * ある。1 トランザクション（D1 の batch）。
 *
 * @throws UniqueConstraintError コードがすでに使われていたとき。それ以外は DatabaseError
 */
export async function createTotpUse(input: CreateTotpUseInput) {
  try {
    await db.batch([
      db
        .delete(userTotpUse)
        .where(
          and(eq(userTotpUse.userId, input.userId), lt(userTotpUse.counter, input.counter - 20)),
        ),
      db
        .insert(userTotpUse)
        .values({ userId: input.userId, counter: input.counter, createdAt: input.now }),
    ])
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('UNIQUE constraint failed')) {
      throw new UniqueConstraintError({ cause })
    }
    throw new DatabaseError({ cause })
  }
}

type CreateTotpFailureInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 現在時刻（コードが入力された時刻） */
  readonly now: Date
  /** この時刻以前に入力された間違ったコードは、もう数えない（削除する） */
  readonly since: Date
  /** 2 段階目をロックする、間違ったコードの回数 */
  readonly maxFailures: number
}

/**
 * 2 段階目の 1 回の試行を、間違ったコードとして数える。ただし、そのユーザーの間違ったコードが
 * すでに `maxFailures` 個あるときは数えない。もう数えない古いものは削除する（1 トランザクション。
 * D1 の batch）。
 *
 * 行はコードを見る前に書く。行を数えるのと新しい行を書くのは 1 つの文
 * （`INSERT … SELECT … WHERE 件数 < maxFailures`）なので、試行がいくつ同時に来ても、行を
 * もらえるのは `maxFailures` 個まで。コードが間違いだと分かってから数えると、同時に来た試行は
 * どれも「まだ数えられていない」件数を読んでしまい、すべて通ってしまう。正しいコードは行を
 * 消し直す（`deleteTotpFailures`）ので、残るのは間違ったコードの分だけ。
 *
 * ```sql
 * INSERT INTO user_totp_failure (id, userId, createdAt)
 * SELECT ?, userId, ? FROM user_totp
 * WHERE userId = ? AND (SELECT count(*) FROM user_totp_failure WHERE userId = ?) < ?
 * RETURNING id
 * ```
 *
 * @returns 試行を数えたなら `true`。間違ったコードがすでに `maxFailures` 個あれば `false`
 * @throws DatabaseError
 */
export async function createTotpFailure(input: CreateTotpFailureInput) {
  try {
    const [, counted] = await db.batch([
      db
        .delete(userTotpFailure)
        .where(
          and(
            eq(userTotpFailure.userId, input.userId),
            lte(userTotpFailure.createdAt, input.since),
          ),
        ),
      db
        .insert(userTotpFailure)
        .select(
          db
            .select({
              id: sql<string>`${createId()}`.as('id'),
              userId: userTotp.userId,
              createdAt: sql<Date>`${sql.param(input.now, userTotpFailure.createdAt)}`.as(
                'createdAt',
              ),
            })
            .from(userTotp)
            .where(
              and(
                eq(userTotp.userId, input.userId),
                lt(
                  db
                    .select({ value: count() })
                    .from(userTotpFailure)
                    .where(eq(userTotpFailure.userId, input.userId)),
                  input.maxFailures,
                ),
              ),
            ),
        )
        .returning({ id: userTotpFailure.id }),
    ])
    return counted.length > 0
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type DeleteTotpFailuresInput = {
  /** ユーザー ID */
  readonly userId: string
}

/**
 * ユーザーの間違ったコードを忘れる。正しいコードが入力されたら、数え直しになる。
 *
 * @throws DatabaseError
 */
export async function deleteTotpFailures(input: DeleteTotpFailuresInput) {
  try {
    await db.delete(userTotpFailure).where(eq(userTotpFailure.userId, input.userId))
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}

type DeleteRecoveryCodeInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 入力されたリカバリーコード */
  readonly code: string
}

/**
 * リカバリーコードを使う。その行を削除する。行を探すのと削除するのが 1 つの文なので、同じ
 * コードを持った 2 つのリクエストが同時に来ても、行を削除できるのは片方だけ。コードが使える
 * のは 1 回だけになる。コードは SHA-256 ハッシュで、そのユーザーのコードの中からだけ探す。
 *
 * ```sql
 * DELETE FROM user_totp_recovery_code WHERE userId = ? AND codeHash = ? RETURNING id
 * ```
 *
 * @returns そのユーザーの未使用のリカバリーコードだったかどうか
 * @throws DatabaseError
 */
export async function deleteRecoveryCode(input: DeleteRecoveryCodeInput) {
  const codeHash = z.string().parse(await sha256(input.code))
  try {
    const rows = await db
      .delete(userTotpRecoveryCode)
      .where(
        and(
          eq(userTotpRecoveryCode.userId, input.userId),
          eq(userTotpRecoveryCode.codeHash, codeHash),
        ),
      )
      .returning({ id: userTotpRecoveryCode.id })
    return rows.length > 0
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
