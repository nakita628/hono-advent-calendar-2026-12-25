import { DateTime, Effect } from 'effect'

import * as StaleRowService from '@/api/services'

/**
 * 1 日 1 回の掃除。退会したユーザーのデータと、期限の切れた行を消す。
 *
 * リクエストの処理は状態を移すところまでにし、消すのはここにまとめる。子の行が増えても、退会の
 * 応答は遅くならない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteStaleRows
 *   participant S as StaleRowService（D1）
 *   U->>S: deleteStaleRows
 *   S-->>U: 完了
 * ```
 *
 * @returns なし。失敗すると DatabaseError
 */
export const deleteStaleRows = Effect.fn('deleteStaleRows')(function* () {
  const now = yield* DateTime.nowAsDate
  yield* StaleRowService.deleteStaleRows({ now })
})
