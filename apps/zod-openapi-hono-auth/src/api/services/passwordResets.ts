import { and, eq, gt, lte } from 'drizzle-orm'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { userPasswordReset } from '@/db'

import { hashSha256 } from './hashes'

// パスワード再設定のリンクのトークンは、ここで作り、ここでハッシュ化する。テーブルに入るのは
// SHA-256 ハッシュで、このモジュールから出ていくのはメールに書くトークン。テーブルを見られても、
// 他人のパスワードを再設定することはできない。

type CreatePasswordResetInput = {
  /** 再設定を頼んだユーザーの ID */
  readonly userId: string
  /** 現在時刻（再設定を頼まれた時刻） */
  readonly now: Date
  /** リンクの有効期限 */
  readonly expiresAt: Date
}

/**
 * パスワードの再設定を登録し、メールのリンクに入れるトークンを返す。
 *
 * 1 人のユーザーが複数の行を持てる（メールごとに 1 行）。送ったリンクは、期限が切れるか、
 * どれか 1 つが使われるまで、どれも使える。そのユーザーの期限切れの行は、同じトランザクション
 * （D1 の batch）で削除する。
 *
 * @returns `token`（256 ビットの乱数の 16 進）。どこにも保存しない
 * @throws DatabaseError
 */
export async function createPasswordReset(input: CreatePasswordResetInput) {
  const token = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const tokenHash = await hashSha256({ value: token })
  try {
    await db.batch([
      db
        .delete(userPasswordReset)
        .where(
          and(
            eq(userPasswordReset.userId, input.userId),
            lte(userPasswordReset.expiresAt, input.now),
          ),
        ),
      db.insert(userPasswordReset).values({
        userId: input.userId,
        tokenHash,
        expiresAt: input.expiresAt,
        createdAt: input.now,
      }),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
  return { token }
}

type DeletePasswordResetInput = {
  /** メールのリンクのトークン */
  readonly token: string
  /** 現在時刻 */
  readonly now: Date
}

/**
 * パスワード再設定のリンクを使う。行を削除し、誰の再設定だったかを返す。行を探すのと削除する
 * のが 1 つの文なので、同じリンクを持った 2 つのリクエストが同時に来ても、行を得るのは片方だけ。
 * リンクが使えるのは 1 回だけになる。期限の切れたリンクは見つからない。
 *
 * ```sql
 * DELETE FROM user_password_reset WHERE tokenHash = ? AND expiresAt > ? RETURNING userId
 * ```
 *
 * @returns 誰の再設定だったか（`userId`）。リンクを知らない、使用済み、期限切れなら undefined
 * @throws DatabaseError
 */
export async function deletePasswordReset(input: DeletePasswordResetInput) {
  const tokenHash = await hashSha256({ value: input.token })
  try {
    const rows = await db
      .delete(userPasswordReset)
      .where(
        and(eq(userPasswordReset.tokenHash, tokenHash), gt(userPasswordReset.expiresAt, input.now)),
      )
      .returning({ userId: userPasswordReset.userId })
    return rows.at(0)
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
