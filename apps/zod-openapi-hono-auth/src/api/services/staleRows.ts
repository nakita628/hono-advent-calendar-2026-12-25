import { inArray, lte } from 'drizzle-orm'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import {
  userLeave,
  userPasswordReset,
  userRefreshTokenFamily,
  users,
  userTmp,
  userTotpTmp,
} from '@/db'

type DeleteStaleRowsInput = {
  /** 現在時刻 */
  readonly now: Date
}

/**
 * もう要らない行を消す。1 トランザクション（D1 の batch）。
 *
 * - 退会したユーザー: `user_leave` を見て、`users` の行を消す。属性・認証情報・2 段階認証などの子の
 *   行も一緒に消える（`ON DELETE CASCADE`）ので、子テーブルが増えてもここは変わらない。
 * - 期限の切れたもの: 仮登録、パスワードの再設定、確かめていない 2 段階認証の設定、ログイン
 *   （リフレッシュトークンの系列）。読むときに期限を確かめているので、残っていても使えない。
 *
 * @throws DatabaseError
 */
export async function deleteStaleRows(input: DeleteStaleRowsInput) {
  try {
    await db.batch([
      db
        .delete(users)
        .where(inArray(users.id, db.select({ id: userLeave.userId }).from(userLeave))),
      db.delete(userTmp).where(lte(userTmp.expiresAt, input.now)),
      db.delete(userPasswordReset).where(lte(userPasswordReset.expiresAt, input.now)),
      db.delete(userTotpTmp).where(lte(userTotpTmp.expiresAt, input.now)),
      db.delete(userRefreshTokenFamily).where(lte(userRefreshTokenFamily.expiresAt, input.now)),
    ])
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
