import * as StaleRowUseCase from '@/api/usecases'

/**
 * 1 日 1 回の定期処理（Cron Triggers。時刻は `cloudflare.config.ts` の `triggers`）。退会した
 * ユーザーのデータと、期限の切れた行を消す。
 *
 * 失敗は、ログに出してから投げる。投げると、Cloudflare の実行の記録にも失敗として残る。消せなかった
 * 行は、次の日に消える。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant T as Cron Triggers
 *   participant H as scheduledHandler
 *   participant U as StaleRowUseCase
 *   T->>H: 1 日 1 回
 *   H->>U: deleteStaleRows
 *   alt 完了
 *     U-->>H: 完了
 *     H-->>T: 成功
 *   else データベースの失敗
 *     U-->>H: DatabaseError
 *     Note over H: ログに出す
 *     H-->>T: 失敗
 *   end
 * ```
 */
export const scheduledHandler = async () => {
  const deleted = await StaleRowUseCase.deleteStaleRows()
  if (deleted.isErr()) {
    console.error('データベースエラー', deleted.error.cause)
    throw new Error('日次の処理に失敗しました', { cause: deleted.error.cause })
  }
}
