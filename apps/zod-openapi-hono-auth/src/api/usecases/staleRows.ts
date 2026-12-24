import * as StaleRowService from '@/api/services'

/**
 * 1 日 1 回の掃除。退会したユーザーのデータと、期限の切れた行を消す。
 *
 * リクエストの処理は状態を移すところまでにし、消すのはここにまとめる。子の行が増えても、退会の
 * 応答は遅くならない。
 *
 * @throws DatabaseError を投げる
 */
export async function deleteStaleRows() {
  await StaleRowService.deleteStaleRows({ now: new Date() })
}
