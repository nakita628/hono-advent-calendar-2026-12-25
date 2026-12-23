import { createId } from '@paralleldrive/cuid2'
import { and, count, eq, gt, lt, lte, max, sql } from 'drizzle-orm'
import { Effect } from 'effect'
import { sha256 } from 'hono/utils/crypto'
import * as z from 'zod'

import { DatabaseError, UniqueConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import { userTotp, userTotpFailure, userTotpRecoveryCode, userTotpTmp, userTotpUse } from '@/db'

// 2 段階認証のテーブル。どれも 1 つの事実だけを持ち、更新する列は無い。
//   user_totp_tmp            発行したが、まだ確かめていない秘密
//   user_totp                確かめ終えた秘密（この行があることが「2 段階認証は有効」を表す）
//   user_totp_use            最後に受け付けたコードの時間ステップ
//   user_totp_failure        間違ったコード
//   user_totp_recovery_code  まだ使われていないリカバリーコード（SHA-256 ハッシュだけ）

const ReadSecondFactorInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
  })
  .readonly()
  .meta({ description: 'ユーザーの 2 段階目を確かめるのに使うものを読むための入力' })

/**
 * ユーザーの 2 段階目を確かめるのに使うものを読む。秘密、最後に受け付けたコードの時間ステップ、
 * 間違ったコードが入力された時刻。3 つの読み取りは 1 往復（D1 の batch）。
 *
 * ```mermaid
 * erDiagram
 *   user_totp ||--o{ user_totp_use : "userId"
 *   user_totp ||--o{ user_totp_failure : "userId"
 *   user_totp {
 *     string userId PK "= userId"
 *     string encryptedSecret "読む"
 *   }
 *   user_totp_use {
 *     string userId FK "= userId"
 *     int counter "いちばん大きいものを読む"
 *   }
 *   user_totp_failure {
 *     string userId FK "= userId"
 *     datetime createdAt "読む"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @returns `encryptedSecret`、`lastCounter`（まだコードを受け付けていなければ undefined）、
 * `failedAt`。2 段階認証が無効なら undefined。失敗すると DatabaseError
 */
export const readSecondFactor = Effect.fn('readSecondFactor')(function* (
  input: z.infer<typeof ReadSecondFactorInput>,
) {
  const [totps, uses, failures] = yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db
          .select({ encryptedSecret: userTotp.encryptedSecret })
          .from(userTotp)
          .where(eq(userTotp.userId, input.userId))
          .limit(1),
        db
          .select({ counter: max(userTotpUse.counter) })
          .from(userTotpUse)
          .where(eq(userTotpUse.userId, input.userId)),
        db
          .select({ createdAt: userTotpFailure.createdAt })
          .from(userTotpFailure)
          .where(eq(userTotpFailure.userId, input.userId)),
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
  const totp = totps.at(0)
  if (totp === undefined) {
    return undefined
  }
  return {
    encryptedSecret: totp.encryptedSecret,
    lastCounter: uses.at(0)?.counter ?? undefined,
    failedAt: failures.map((failure) => failure.createdAt),
  } as const
})

const CreateTotpTmpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    encryptedSecret: z.string().meta({
      description: '暗号化した TOTP の秘密（JWE）',
      example:
        'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..MTIzNDU2Nzg5MDEy.Y2lwaGVydGV4dA.dGFnMTIzNDU2Nzg5MDEyMzQ',
    }),
    now: z.date().meta({ description: '現在時刻（設定を始めた時刻）' }),
    expiresAt: z.date().meta({ description: '設定の有効期限' }),
  })
  .readonly()
  .meta({ description: 'まだ確かめていない設定の秘密を保存するための入力' })

/**
 * 2 段階認証の設定の秘密を、コードで確かめるまで持っておく。ユーザーごとに設定は 1 つ。もう一度
 * 始めると、秘密を置き換える（削除と挿入を 1 トランザクションで行う。D1 の batch）。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_totp_tmp : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_totp_tmp {
 *     string userId PK "userId（前の行は削除）"
 *     string encryptedSecret "encryptedSecret"
 *     datetime expiresAt "expiresAt"
 *     datetime createdAt "now"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.encryptedSecret - 暗号化した TOTP の秘密（JWE）
 * @param input.now - 現在時刻（設定を始めた時刻）
 * @param input.expiresAt - 設定の有効期限
 * @returns なし。失敗すると DatabaseError
 */
export const createTotpTmp = Effect.fn('createTotpTmp')(function* (
  input: z.infer<typeof CreateTotpTmpInput>,
) {
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
        db.insert(userTotpTmp).values({
          userId: input.userId,
          encryptedSecret: input.encryptedSecret,
          expiresAt: input.expiresAt,
          createdAt: input.now,
        }),
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
})

const ReadTotpTmpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: 'まだ確かめていない設定の秘密を読むための入力' })

/**
 * ユーザーが始めた設定の秘密を読む。期限の切れた設定は見つからない。
 *
 * ```mermaid
 * erDiagram
 *   user_totp_tmp {
 *     string userId PK "= userId"
 *     string encryptedSecret "読む"
 *     datetime expiresAt "> now"
 *   }
 * ```
 *
 * ```sql
 * SELECT encryptedSecret FROM user_totp_tmp WHERE userId = ? AND expiresAt > ? LIMIT 1
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.now - 現在時刻
 * @returns `encryptedSecret`。進行中の設定が無ければ undefined。失敗すると DatabaseError
 */
export const readTotpTmp = Effect.fn('readTotpTmp')(function* (
  input: z.infer<typeof ReadTotpTmpInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .select({ encryptedSecret: userTotpTmp.encryptedSecret })
        .from(userTotpTmp)
        .where(and(eq(userTotpTmp.userId, input.userId), gt(userTotpTmp.expiresAt, input.now)))
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return rows.at(0)
})

const CreateTotpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    encryptedSecret: z.string().meta({
      description: '設定の、暗号化した TOTP の秘密（JWE）',
      example:
        'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..MTIzNDU2Nzg5MDEy.Y2lwaGVydGV4dA.dGFnMTIzNDU2Nzg5MDEyMzQ',
    }),
    counter: z.number().meta({
      description: '設定を確かめたコードの時間ステップ',
      example: 59190720,
    }),
    recoveryCodes: z
      .array(z.string().meta({ description: 'リカバリーコード', example: 'JBSW-Y3DP-EHPK-3PXP' }))
      .readonly()
      .meta({ description: '発行するリカバリーコード。保存するのはハッシュだけ' }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: '2 段階認証を有効にするための入力' })

/**
 * 2 段階認証を有効にする。秘密を `user_totp_tmp` から `user_totp` へ移し、設定を確かめたコードの
 * 時間ステップ（同じコードで後からログインできないようにする）と、リカバリーコードの
 * SHA-256 ハッシュを保存する。1 トランザクション（D1 の batch）。
 *
 * `user_totp` はユーザーごとに 1 行。2 つのリクエストが同時に確かめたときは、2 つ目の挿入が主キーに
 * 当たり、2 つ目は何も保存しない。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_totp_tmp : "userId"
 *   users ||--o| user_totp : "userId"
 *   users ||--o{ user_totp_use : "userId"
 *   users ||--o{ user_totp_recovery_code : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_totp_tmp {
 *     string userId PK "削除"
 *   }
 *   user_totp {
 *     string userId PK "userId（すでに有効なら UniqueConstraintError）"
 *     string encryptedSecret "encryptedSecret"
 *     datetime createdAt "now"
 *   }
 *   user_totp_use {
 *     string userId FK "userId"
 *     int counter "counter"
 *   }
 *   user_totp_recovery_code {
 *     string userId FK "userId"
 *     string codeHash UK "それぞれのコードの SHA-256"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.encryptedSecret - 設定の、暗号化した TOTP の秘密（JWE）
 * @param input.counter - 設定を確かめたコードの時間ステップ
 * @param input.recoveryCodes - 発行するリカバリーコード。保存するのはハッシュだけ
 * @param input.now - 現在時刻
 * @returns なし。2 段階認証がすでに有効なら UniqueConstraintError、それ以外の失敗は DatabaseError
 */
export const createTotp = Effect.fn('createTotp')(function* (
  input: z.infer<typeof CreateTotpInput>,
) {
  const codeHashes = yield* Effect.promise(() =>
    Promise.all(input.recoveryCodes.map((code) => sha256(code))),
  )
  const recoveryCodes = codeHashes.flatMap((codeHash) =>
    codeHash === null ? [] : [{ userId: input.userId, codeHash, createdAt: input.now }],
  )
  // `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では起こらない。起きたら、
  // リクエストの失敗ではなくランタイムの欠陥。
  if (recoveryCodes.length !== input.recoveryCodes.length) {
    return yield* Effect.die('この環境では SHA-256 を使えません')
  }
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.insert(userTotp).values({
          userId: input.userId,
          encryptedSecret: input.encryptedSecret,
          createdAt: input.now,
        }),
        db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
        db
          .insert(userTotpUse)
          .values({ userId: input.userId, counter: input.counter, createdAt: input.now }),
        db.insert(userTotpRecoveryCode).values(recoveryCodes),
      ]),
    catch: (cause) =>
      cause instanceof Error && cause.message.includes('UNIQUE constraint failed')
        ? new UniqueConstraintError({ cause })
        : new DatabaseError({ cause }),
  })
  return undefined
})

const DeleteTotpInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
  })
  .readonly()
  .meta({ description: '2 段階認証を無効にするための入力' })

/**
 * 2 段階認証を無効にする。秘密と、それに属するもの（進行中の設定、受け付けた時間ステップ、間違った
 * コード、リカバリーコード）をすべて削除する。1 トランザクション（D1 の batch）。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_totp : "userId"
 *   users ||--o| user_totp_tmp : "userId"
 *   users ||--o{ user_totp_use : "userId"
 *   users ||--o{ user_totp_failure : "userId"
 *   users ||--o{ user_totp_recovery_code : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_totp {
 *     string userId PK "削除"
 *   }
 *   user_totp_tmp {
 *     string userId PK "削除"
 *   }
 *   user_totp_use {
 *     string userId FK "削除"
 *   }
 *   user_totp_failure {
 *     string userId FK "削除"
 *   }
 *   user_totp_recovery_code {
 *     string userId FK "削除"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @returns なし。失敗すると DatabaseError
 */
export const deleteTotp = Effect.fn('deleteTotp')(function* (
  input: z.infer<typeof DeleteTotpInput>,
) {
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db.delete(userTotp).where(eq(userTotp.userId, input.userId)),
        db.delete(userTotpTmp).where(eq(userTotpTmp.userId, input.userId)),
        db.delete(userTotpUse).where(eq(userTotpUse.userId, input.userId)),
        db.delete(userTotpFailure).where(eq(userTotpFailure.userId, input.userId)),
        db.delete(userTotpRecoveryCode).where(eq(userTotpRecoveryCode.userId, input.userId)),
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
})

const CreateTotpUseInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    counter: z.number().meta({ description: '受け付けたコードの時間ステップ', example: 59190720 }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: '受け付けたコードの時間ステップを保存するための入力' })

/**
 * 受け付けたコードの時間ステップを保存する。コードを 1 回しか使えなくするのは、これ。
 *
 * 同じコードを持った 2 つのリクエストが同時に来ると、どちらもコードを正しいと判定する。決着を
 * 付けるのは一意インデックス `user_totp_use_userId_counter_key` で、2 つ目の挿入が失敗する。その
 * ためには直近の時間ステップの行を残しておく必要があるので、削除するのは 20 ステップ（10 分）より
 * 前の行だけ。そこまで古い時間ステップのコードは、とうに受け付ける範囲の外にある。
 * 1 トランザクション（D1 の batch）。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o{ user_totp_use : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_totp_use {
 *     string id PK "新しい cuid2"
 *     string userId FK "userId（20 ステップより前の行は削除）"
 *     int counter "counter（保存済みなら UniqueConstraintError）"
 *     datetime createdAt "now"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.counter - 受け付けたコードの時間ステップ
 * @param input.now - 現在時刻
 * @returns なし。コードがすでに使われていたら UniqueConstraintError、それ以外の失敗は DatabaseError
 */
export const createTotpUse = Effect.fn('createTotpUse')(function* (
  input: z.infer<typeof CreateTotpUseInput>,
) {
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db
          .delete(userTotpUse)
          .where(
            and(eq(userTotpUse.userId, input.userId), lt(userTotpUse.counter, input.counter - 20)),
          ),
        db
          .insert(userTotpUse)
          .values({ userId: input.userId, counter: input.counter, createdAt: input.now }),
      ]),
    catch: (cause) =>
      cause instanceof Error && cause.message.includes('UNIQUE constraint failed')
        ? new UniqueConstraintError({ cause })
        : new DatabaseError({ cause }),
  })
})

const CreateTotpFailureInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    now: z.date().meta({ description: '現在時刻（コードが入力された時刻）' }),
    since: z.date().meta({
      description: 'この時刻以前に入力された間違ったコードは、もう数えない（削除する）',
    }),
    maxFailures: z
      .number()
      .meta({ description: '2 段階目をロックする、間違ったコードの回数', example: 5 }),
  })
  .readonly()
  .meta({ description: '2 段階目の試行を数えるための入力' })

/**
 * 2 段階目の 1 回の試行を、間違ったコードとして数える。ただし、そのユーザーの間違ったコードがすでに
 * `maxFailures` 個あるときは数えない。もう数えない古いものは削除する（1 トランザクション。D1 の
 * batch）。
 *
 * 行はコードを見る前に書く。行を数えるのと新しい行を書くのは 1 つの文
 * （`INSERT … SELECT … WHERE count < maxFailures`）なので、試行がいくつ同時に来ても、行を
 * もらえるのは `maxFailures` 個まで。コードが間違いだと分かってから数えると、同時に来た試行はすべて
 * 通ってしまう。正しいコードは行を消し直す（`deleteTotpFailures`）ので、残るのは間違ったコードの
 * 分だけ。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_totp : "userId"
 *   users ||--o{ user_totp_failure : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_totp {
 *     string userId PK "行が必要（2 段階認証が有効）"
 *   }
 *   user_totp_failure {
 *     string id PK "新しい cuid2"
 *     string userId FK "userId"
 *     datetime createdAt "now（since 以前の行は削除）"
 *   }
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.now - 現在時刻（コードが入力された時刻）
 * @param input.since - この時刻以前に入力された間違ったコードは、もう数えない（削除する）
 * @param input.maxFailures - 2 段階目をロックする、間違ったコードの回数
 * @returns 試行を数えたなら `true`。間違ったコードがすでに `maxFailures` 個あれば `false`。
 * 失敗すると DatabaseError
 */
export const createTotpFailure = Effect.fn('createTotpFailure')(function* (
  input: z.infer<typeof CreateTotpFailureInput>,
) {
  const [, counted] = yield* Effect.tryPromise({
    try: () =>
      db.batch([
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
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return counted.length > 0
})

const DeleteTotpFailuresInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
  })
  .readonly()
  .meta({ description: 'ユーザーの間違ったコードを忘れるための入力' })

/**
 * ユーザーの間違ったコードを忘れる。正しいコードが入力されたら、数え直しになる。
 *
 * ```mermaid
 * erDiagram
 *   user_totp_failure {
 *     string userId FK "= userId。削除"
 *   }
 * ```
 *
 * ```sql
 * DELETE FROM user_totp_failure WHERE userId = ?
 * ```
 *
 * @param input.userId - ユーザー ID
 * @returns なし。失敗すると DatabaseError
 */
export const deleteTotpFailures = Effect.fn('deleteTotpFailures')(function* (
  input: z.infer<typeof DeleteTotpFailuresInput>,
) {
  yield* Effect.tryPromise({
    try: () => db.delete(userTotpFailure).where(eq(userTotpFailure.userId, input.userId)),
    catch: (cause) => new DatabaseError({ cause }),
  })
})

const DeleteRecoveryCodeInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    code: z.string().meta({
      description: '入力されたリカバリーコード',
      example: 'JBSW-Y3DP-EHPK-3PXP',
    }),
  })
  .readonly()
  .meta({ description: 'リカバリーコードを使うための入力' })

/**
 * リカバリーコードを使う。その行を削除する。行を探すのと削除するのが 1 つの文なので、同じコードを
 * 持った 2 つのリクエストが同時に来ても、行を削除できるのは片方だけ。コードが使えるのは 1 回だけに
 * なる。コードは SHA-256 ハッシュで、そのユーザーのコードの中からだけ探す。
 *
 * ```mermaid
 * erDiagram
 *   user_totp_recovery_code {
 *     string id PK "返す"
 *     string userId FK "= userId"
 *     string codeHash UK "= code の SHA-256。行は削除"
 *   }
 * ```
 *
 * ```sql
 * DELETE FROM user_totp_recovery_code WHERE userId = ? AND codeHash = ? RETURNING id
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.code - 入力されたリカバリーコード
 * @returns そのユーザーの未使用のリカバリーコードだったかどうか。失敗すると DatabaseError
 */
export const deleteRecoveryCode = Effect.fn('deleteRecoveryCode')(function* (
  input: z.infer<typeof DeleteRecoveryCodeInput>,
) {
  const codeHash = yield* Effect.promise(() => sha256(input.code))
  if (codeHash === null) {
    return yield* Effect.die('この環境では SHA-256 を使えません')
  }
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .delete(userTotpRecoveryCode)
        .where(
          and(
            eq(userTotpRecoveryCode.userId, input.userId),
            eq(userTotpRecoveryCode.codeHash, codeHash),
          ),
        )
        .returning({ id: userTotpRecoveryCode.id }),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return rows.length > 0
})
