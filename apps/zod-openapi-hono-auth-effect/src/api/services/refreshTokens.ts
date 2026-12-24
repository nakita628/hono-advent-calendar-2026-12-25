import { createId } from '@paralleldrive/cuid2'
import { and, desc, eq, gt, inArray, isNull, ne } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { Effect } from 'effect'
import * as z from 'zod'

import { DatabaseError, ForeignKeyConstraintError } from '@/api/errors'
import { db } from '@/api/infra'
import { userRefreshToken, userRefreshTokenFamily } from '@/db'

// 系列 1 つが、ログイン 1 回にあたる。ユーザーには「ログイン中の端末」として見せる。系列の ID が端末の
// ID なので、`familyId` のブランドは `DeviceId`。

// user_refresh_token の自己結合: 提示されたトークンを置き換えたトークンと、置き換える側から見た
// 提示されたトークン。
const nextToken = alias(userRefreshToken, 'next_token')
const previousToken = alias(userRefreshToken, 'previous_token')

const CreateRefreshTokenFamilyInput = z
  .object({
    userId: z
      .string()
      .meta({ description: 'ログインするユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
    now: z.date().meta({ description: '現在時刻（ログインした時刻）' }),
    familyExpiresAt: z.date().meta({ description: 'ログイン（系列）の有効期限' }),
    expiresAt: z.date().meta({ description: '最初のリフレッシュトークンの有効期限' }),
  })
  .readonly()
  .meta({ description: 'ログイン（リフレッシュトークンの系列）を始めるための入力' })

/**
 * ログインを始める。リフレッシュトークンの系列と最初のトークンを 1 つの batch
 * （1 トランザクション）で挿入する。トークン自体は保存しない。呼び出し側が、2 つの行を指す JWT に
 * 署名する。期限の切れた系列は、日次の処理（`deleteStaleRows`）が消す。
 *
 * ```mermaid
 * erDiagram
 *   user_refresh_token_family ||--o{ user_refresh_token : "familyId"
 *   user_refresh_token_family {
 *     string id PK "新しい cuid2（JWT の sid）"
 *     string userId FK "ログインするユーザー"
 *     string userAgent "userAgent（送ってこなければ null）"
 *     datetime expiresAt "familyExpiresAt"
 *     datetime createdAt "now"
 *   }
 *   user_refresh_token {
 *     string id PK "新しい cuid2（JWT の jti）"
 *     string familyId FK "新しい系列"
 *     string previousTokenId UK "null: ログインの最初のトークン"
 *     datetime expiresAt "expiresAt"
 *     datetime createdAt "now"
 *   }
 * ```
 *
 * @param input.userId - ログインするユーザーの ID
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @param input.now - 現在時刻（ログインした時刻）
 * @param input.familyExpiresAt - ログイン（系列）の有効期限
 * @param input.expiresAt - 最初のリフレッシュトークンの有効期限
 * @returns `familyId` と最初のトークン（`tokenId`・`createdAt`・`expiresAt`）。失敗すると
 * DatabaseError
 */
export const createRefreshTokenFamily = Effect.fn('createRefreshTokenFamily')(function* (
  input: z.infer<typeof CreateRefreshTokenFamilyInput>,
) {
  const familyId = createId()
  const tokenId = createId()
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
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
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return { familyId, tokenId, createdAt: input.now, expiresAt: input.expiresAt } as const
})

const ReadRefreshTokenFamilyInput = z
  .object({
    userId: z.string().brand<'UserId'>().meta({
      description: 'ユーザーの ID（リフレッシュトークンの `sub`）',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
    familyId: z.string().brand<'DeviceId'>().meta({
      description: 'ログインの ID（リフレッシュトークンの `sid`）',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
    tokenId: z.string().brand<'RefreshTokenId'>().meta({
      description: '提示されたトークンの ID（リフレッシュトークンの `jti`）',
      example: 'jt9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'リフレッシュトークンが属するログインを読むための入力' })

/**
 * 検証済みのリフレッシュトークンが属するログインを、データベースがそのトークンについて知っている
 * こと（トークン自身の行と、それを置き換えたトークンの行）とともに読む。
 *
 * 3 つの ID はトークンのクレームから取り、すべて一致しなければならない。系列があるのにトークンの
 * 行が無いのは、そのトークンが置き換えられ、後継もさらに置き換えられたとき。系列は現在のトークンと
 * 1 つ前のトークンしか持たない。
 *
 * ```mermaid
 * erDiagram
 *   user_refresh_token_family ||--o| user_refresh_token : "提示されたトークン"
 *   user_refresh_token ||--o| next_token : "previousTokenId"
 *   user_refresh_token_family {
 *     string id PK "= familyId"
 *     string userId FK "= userId"
 *     datetime expiresAt "読む"
 *   }
 *   user_refresh_token {
 *     string id PK "= tokenId"
 *     string familyId FK "= その系列"
 *     datetime expiresAt "読む"
 *   }
 *   next_token {
 *     string id PK "読む"
 *     string previousTokenId UK "= tokenId"
 *     datetime createdAt "読む"
 *     datetime expiresAt "読む"
 *   }
 * ```
 *
 * @param input.userId - ユーザーの ID（リフレッシュトークンの `sub`）
 * @param input.familyId - ログインの ID（リフレッシュトークンの `sid`）
 * @param input.tokenId - 提示されたトークンの ID（リフレッシュトークンの `jti`）
 * @returns 系列の `expiresAt`、`token`（行が無ければ null）、`next`（トークンが未使用なら null）。
 * ログインが無ければ undefined。失敗すると DatabaseError
 */
export const readRefreshTokenFamily = Effect.fn('readRefreshTokenFamily')(function* (
  input: z.infer<typeof ReadRefreshTokenFamilyInput>,
) {
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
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
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return rows.at(0)
})

const ReadRefreshTokenFamiliesInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ユーザーの ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: '続いているログインをすべて読むための入力' })

/**
 * ユーザーの、いま続いているログインを、最後に使った順に読む。
 *
 * 続いているかどうかは、更新のとき（`readRefreshDecision`）と同じ条件で決まる。ログインにも、まだ
 * 置き換えていないトークンにも、期限が残っていること。そのトークンは最後の更新で発行したものなので、
 * 発行した日時がログインを最後に使った日時になる。アクセストークンの期限が 5 分なので、使っている間の
 * ずれも 5 分まで。
 *
 * ```mermaid
 * erDiagram
 *   user_refresh_token_family ||--o{ user_refresh_token : "現在のトークン"
 *   user_refresh_token ||--o| next_token : "previousTokenId"
 *   user_refresh_token_family {
 *     string id PK "読む"
 *     string userId FK "= userId"
 *     string userAgent "読む"
 *     datetime expiresAt "> now"
 *     datetime createdAt "読む"
 *   }
 *   user_refresh_token {
 *     string familyId FK "= その系列"
 *     datetime expiresAt "> now"
 *     datetime createdAt "読む（新しい順）"
 *   }
 *   next_token {
 *     string id PK "行が無い（置き換えられていない）"
 *   }
 * ```
 *
 * @param input.userId - ユーザーの ID
 * @param input.now - 現在時刻
 * @returns ログインの配列（`familyId`・`userAgent`・`createdAt`・`lastUsedAt`）。失敗すると
 * DatabaseError
 */
export const readRefreshTokenFamilies = Effect.fn('readRefreshTokenFamilies')(function* (
  input: z.infer<typeof ReadRefreshTokenFamiliesInput>,
) {
  return yield* Effect.tryPromise({
    try: () =>
      db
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
        .orderBy(desc(userRefreshToken.createdAt)),
    catch: (cause) => new DatabaseError({ cause }),
  })
})

const CreateRotatedRefreshTokenInput = z
  .object({
    familyId: z.string().brand<'DeviceId'>().meta({
      description: 'ログインの ID（リフレッシュトークンの `sid`）',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
    previousTokenId: z.string().brand<'RefreshTokenId'>().meta({
      description: '置き換えるトークンの ID（提示されたリフレッシュトークンの `jti`）',
      example: 'jt9a2b3c4d5e6f7g8h9i0j1k',
    }),
    now: z.date().meta({ description: '現在時刻' }),
    expiresAt: z.date().meta({ description: '新しいトークンの有効期限' }),
  })
  .readonly()
  .meta({ description: 'リフレッシュトークンを新しいものに置き換える（ローテーション）ための入力' })

/**
 * リフレッシュトークンをローテーションする。置き換えるトークンを挿入し、そのトークンを返す。1 つの
 * batch（1 トランザクション）で次の 3 つを行う。
 *
 * 1. `previousTokenId` が置き換えられる側を指す新しいトークンを挿入する。この列は一意なので、
 *    トークンは 1 度しか置き換えられない。別のリクエストが一瞬早く置き換えていれば、この挿入は
 *    何もしない（`ON CONFLICT DO NOTHING`）。
 * 2. 置き換えられる側がかつて置き換えたトークンを削除する。2 世代前でもう要らないので、系列が
 *    持つ行は 2 つまでになる。
 * 3. 提示されたトークンを置き換えるトークンを読む。手順 1 の行か、別のリクエストが挿入した行。
 *    競合したリクエストは同じトークンを受け取る。
 *
 * ```mermaid
 * erDiagram
 *   user_refresh_token_family ||--o{ user_refresh_token : "familyId"
 *   user_refresh_token {
 *     string id PK "新しい cuid2。previousTokenId が置き換えた行は削除"
 *     string familyId FK "= familyId（その間にログインが失効していたら失敗）"
 *     string previousTokenId UK "= previousTokenId（置き換え済みなら何もしない）"
 *     datetime expiresAt "expiresAt"
 *     datetime createdAt "now"
 *   }
 * ```
 *
 * @param input.familyId - ログインの ID（リフレッシュトークンの `sid`）
 * @param input.previousTokenId - 置き換えるトークンの ID（提示されたリフレッシュトークンの `jti`）
 * @param input.now - 現在時刻
 * @param input.expiresAt - 新しいトークンの有効期限
 * @returns 置き換えるトークン（`tokenId`・`createdAt`・`expiresAt`）。見つからなければ undefined。
 * その間にログインが削除されていたら ForeignKeyConstraintError、それ以外の失敗は
 * DatabaseError
 */
export const createRotatedRefreshToken = Effect.fn('createRotatedRefreshToken')(function* (
  input: z.infer<typeof CreateRotatedRefreshTokenInput>,
) {
  const tokenId = createId()
  const results = yield* Effect.tryPromise({
    try: () =>
      db.batch([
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
      ]),
    catch: (cause) =>
      cause instanceof Error && cause.message.includes('FOREIGN KEY constraint failed')
        ? new ForeignKeyConstraintError({ cause })
        : new DatabaseError({ cause }),
  })
  return results[2].at(0)
})

const DeleteRefreshTokenFamilyInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ログインの持ち主の ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    familyId: z.string().brand<'DeviceId'>().meta({
      description: '終わらせるログインの ID（トークンの `sid`）',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'ログインを終えるための入力' })

/**
 * ログインを終える。リフレッシュトークンの系列を削除する。トークンも一緒に消える
 * （`ON DELETE CASCADE`）ので、そのログインのリフレッシュトークンは二度と使えない。すでに無い系列の
 * 削除はエラーにしない。ほかのユーザーの系列は、ID を知っていても消せない。
 *
 * ```mermaid
 * erDiagram
 *   user_refresh_token_family ||--o{ user_refresh_token : "familyId（cascade）"
 *   user_refresh_token_family {
 *     string id PK "= familyId。削除"
 *     string userId FK "= userId"
 *   }
 *   user_refresh_token {
 *     string familyId FK "系列と一緒に削除"
 *   }
 * ```
 *
 * @param input.userId - ログインの持ち主の ID
 * @param input.familyId - 終わらせるログインの ID（トークンの `sid`）
 * @returns なし。失敗すると DatabaseError
 */
export const deleteRefreshTokenFamily = Effect.fn('deleteRefreshTokenFamily')(function* (
  input: z.infer<typeof DeleteRefreshTokenFamilyInput>,
) {
  yield* Effect.tryPromise({
    try: () =>
      db
        .delete(userRefreshTokenFamily)
        .where(
          and(
            eq(userRefreshTokenFamily.id, input.familyId),
            eq(userRefreshTokenFamily.userId, input.userId),
          ),
        ),
    catch: (cause) => new DatabaseError({ cause }),
  })
})

const DeleteOtherRefreshTokenFamiliesInput = z
  .object({
    userId: z
      .string()
      .brand<'UserId'>()
      .meta({ description: 'ログインの持ち主の ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    familyId: z.string().brand<'DeviceId'>().meta({
      description: '残すログインの ID（トークンの `sid`）',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'ほかのログインをすべて終えるための入力' })

/**
 * 1 つを残して、ユーザーのほかのログインをすべて終える。
 *
 * ```mermaid
 * erDiagram
 *   user_refresh_token_family ||--o{ user_refresh_token : "familyId（cascade）"
 *   user_refresh_token_family {
 *     string id PK "≠ familyId。削除"
 *     string userId FK "= userId"
 *   }
 *   user_refresh_token {
 *     string familyId FK "系列と一緒に削除"
 *   }
 * ```
 *
 * @param input.userId - ログインの持ち主の ID
 * @param input.familyId - 残すログインの ID（トークンの `sid`）
 * @returns なし。失敗すると DatabaseError
 */
export const deleteOtherRefreshTokenFamilies = Effect.fn('deleteOtherRefreshTokenFamilies')(
  function* (input: z.infer<typeof DeleteOtherRefreshTokenFamiliesInput>) {
    yield* Effect.tryPromise({
      try: () =>
        db
          .delete(userRefreshTokenFamily)
          .where(
            and(
              ne(userRefreshTokenFamily.id, input.familyId),
              eq(userRefreshTokenFamily.userId, input.userId),
            ),
          ),
      catch: (cause) => new DatabaseError({ cause }),
    })
  },
)
