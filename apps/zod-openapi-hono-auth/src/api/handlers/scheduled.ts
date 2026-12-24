import * as StaleRowUseCase from '@/api/usecases'

/**
 * 1 日 1 回の定期処理（Cron Triggers。時刻は `cloudflare.config.ts` の `triggers`）。退会した
 * ユーザーのデータと、期限の切れた行を消す。
 *
 * 失敗は、ログに出してから投げ直す。投げ直すと、Cloudflare の実行の記録にも失敗として残る。
 * 消せなかった行は、次の日に消える。
 */
export async function scheduledHandler() {
  try {
    await StaleRowUseCase.deleteStaleRows()
  } catch (error) {
    console.error('日次の処理に失敗しました', error)
    throw error
  }
}
