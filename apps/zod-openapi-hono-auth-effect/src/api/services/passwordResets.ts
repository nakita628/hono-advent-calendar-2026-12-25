import { and, eq, gt } from 'drizzle-orm'
import { Effect } from 'effect'
import { sha256 } from 'hono/utils/crypto'
import * as z from 'zod'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { userPasswordReset } from '@/db'

// パスワード再設定のリンクのトークンは、ここで作り、ここでハッシュ化する。テーブルに入るのは
// SHA-256 ハッシュで、このモジュールから出ていくのはメールに書くトークン。テーブルを見られても、
// 他人のパスワードを再設定することはできない。

const CreatePasswordResetInput = z
  .object({
    userId: z.string().meta({
      description: '再設定を頼んだユーザーの ID',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
    now: z.date().meta({ description: '現在時刻（再設定を頼まれた時刻）' }),
    expiresAt: z.date().meta({ description: 'リンクの有効期限' }),
  })
  .readonly()
  .meta({ description: 'パスワードの再設定を登録するための入力' })

/**
 * パスワードの再設定を登録し、メールのリンクに入れるトークンを返す。
 *
 * 1 人のユーザーが複数の行を持てる（メールごとに 1 行）。送ったリンクは、期限が切れるか、どれか
 * 1 つが使われるまで、どれも使える。期限の切れた行は、日次の処理（`deleteStaleRows`）が消す。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o{ user_password_reset : "userId"
 *   users {
 *     string id PK "= userId"
 *   }
 *   user_password_reset {
 *     string id PK "新しい cuid2"
 *     string userId FK "userId"
 *     string tokenHash UK "新しいトークンの SHA-256"
 *     datetime expiresAt "expiresAt"
 *     datetime createdAt "now"
 *   }
 * ```
 *
 * @param input.userId - 再設定を頼んだユーザーの ID
 * @param input.now - 現在時刻（再設定を頼まれた時刻）
 * @param input.expiresAt - リンクの有効期限
 * @returns `token`（256 ビットの乱数の 16 進）。どこにも保存しない。失敗すると DatabaseError
 */
export const createPasswordReset = Effect.fn('createPasswordReset')(function* (
  input: z.infer<typeof CreatePasswordResetInput>,
) {
  const token = crypto.getRandomValues(new Uint8Array(32)).toHex()
  // `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では起こらない。起きたら、
  // リクエストの失敗ではなくランタイムの欠陥。
  const tokenHash = yield* Effect.promise(async () => z.string().parse(await sha256(token)))
  yield* Effect.tryPromise({
    try: () =>
      db.insert(userPasswordReset).values({
        userId: input.userId,
        tokenHash,
        expiresAt: input.expiresAt,
        createdAt: input.now,
      }),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return { token } as const
})

const DeletePasswordResetInput = z
  .object({
    token: z.string().brand<'PasswordResetToken'>().meta({
      description: 'メールのリンクのトークン',
      example: '9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b',
    }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: 'パスワード再設定のリンクを使うための入力' })

/**
 * パスワード再設定のリンクを使う。行を削除し、誰の再設定だったかを返す。行を探すのと削除するのが
 * 1 つの文なので、同じリンクを持った 2 つのリクエストが同時に来ても、行を得るのは片方だけ。リンクが
 * 使えるのは 1 回だけになる。期限の切れたリンクは見つからない。
 *
 * ```mermaid
 * erDiagram
 *   user_password_reset {
 *     string userId FK "返す"
 *     string tokenHash UK "= token の SHA-256。行は削除"
 *     datetime expiresAt "> now"
 *   }
 * ```
 *
 * ```sql
 * DELETE FROM user_password_reset WHERE tokenHash = ? AND expiresAt > ? RETURNING userId
 * ```
 *
 * @param input.token - メールのリンクのトークン
 * @param input.now - 現在時刻
 * @returns 誰の再設定だったか（`userId`）。リンクを知らない、使用済み、期限切れなら undefined。
 * 失敗すると DatabaseError
 */
export const deletePasswordReset = Effect.fn('deletePasswordReset')(function* (
  input: z.infer<typeof DeletePasswordResetInput>,
) {
  const tokenHash = yield* Effect.promise(async () => z.string().parse(await sha256(input.token)))
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .delete(userPasswordReset)
        .where(
          and(
            eq(userPasswordReset.tokenHash, tokenHash),
            gt(userPasswordReset.expiresAt, input.now),
          ),
        )
        .returning({ userId: userPasswordReset.userId }),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return rows.at(0)
})
