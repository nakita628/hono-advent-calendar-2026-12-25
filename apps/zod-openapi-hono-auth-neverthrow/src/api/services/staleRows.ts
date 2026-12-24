import { inArray, lte } from 'drizzle-orm'
import { ok, ResultAsync, safeTry } from 'neverthrow'
import * as z from 'zod'

import { databaseError } from '@/api/errors'
import { db } from '@/api/infra'
import {
  userLeave,
  userPasswordReset,
  userRefreshTokenFamily,
  users,
  userTmp,
  userTotpTmp,
} from '@/db'

const DeleteStaleRowsInput = z
  .object({
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: 'もう要らない行を消すための入力' })

/**
 * もう要らない行を消す。1 トランザクション（D1 の batch）。
 *
 * - 退会したユーザー: `user_leave` を見て、`users` の行を消す。属性・認証情報・2 段階認証などの子の
 *   行も一緒に消える（`ON DELETE CASCADE`）ので、子テーブルが増えてもここは変わらない。
 * - 期限の切れたもの: 仮登録、パスワードの再設定、確かめていない 2 段階認証の設定、ログイン
 *   （リフレッシュトークンの系列）。読むときに期限を確かめているので、残っていても使えない。
 *
 * ```mermaid
 * erDiagram
 *   users ||--o| user_leave : "userId"
 *   users ||--o{ user_password_reset : "userId"
 *   users ||--o| user_totp_tmp : "userId"
 *   users ||--o{ user_refresh_token_family : "userId"
 *   users {
 *     string id PK "user_leave に行があれば削除（子の行も一緒に消える）"
 *   }
 *   user_leave {
 *     string userId PK "読む"
 *   }
 *   user_tmp {
 *     datetime expiresAt "now 以前なら削除"
 *   }
 *   user_password_reset {
 *     datetime expiresAt "now 以前なら削除"
 *   }
 *   user_totp_tmp {
 *     datetime expiresAt "now 以前なら削除"
 *   }
 *   user_refresh_token_family {
 *     datetime expiresAt "now 以前なら削除（トークンも一緒に消える）"
 *   }
 * ```
 *
 * @param input.now - 現在時刻
 * @returns なし。失敗すると DatabaseError
 */
export const deleteStaleRows = (input: z.infer<typeof DeleteStaleRowsInput>) =>
  safeTry(async function* () {
    yield* ResultAsync.fromPromise(
      db.batch([
        db
          .delete(users)
          .where(inArray(users.id, db.select({ id: userLeave.userId }).from(userLeave))),
        db.delete(userTmp).where(lte(userTmp.expiresAt, input.now)),
        db.delete(userPasswordReset).where(lte(userPasswordReset.expiresAt, input.now)),
        db.delete(userTotpTmp).where(lte(userTotpTmp.expiresAt, input.now)),
        db.delete(userRefreshTokenFamily).where(lte(userRefreshTokenFamily.expiresAt, input.now)),
      ]),
      (cause) => databaseError({ cause }),
    )
    return ok()
  })
