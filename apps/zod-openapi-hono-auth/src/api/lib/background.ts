import type { Context } from 'hono'

import { DatabaseError, MailError } from '@/api/errors'

/**
 * 応答を返した後に続ける仕事を始める（Workers の `waitUntil`）。仕事の失敗はここでログに出す。
 *
 * handler は先に応答を返すので、仕事が投げたエラーは handler の try / catch にも `app.onError`
 * にも届かない。ここで受けないと、ログにも出ないまま消える（ローカルの Miniflare で確かめた）。
 * クライアントには伝えない。応答はもう返っているうえ、伝えると「何が見つかったか」まで伝わる。
 *
 * - DatabaseError: 原因をログに出す
 * - MailError: Resend が返した内容をログに出す
 * - それ以外: エラーをログに出す
 */
export function runAfterResponse(c: Context, work: () => Promise<void>) {
  c.executionCtx.waitUntil(runAndLogFailure(work))
}

/** 仕事を最後まで実行し、失敗をログに出す（runAfterResponse の一部）。この関数は失敗しない。 */
async function runAndLogFailure(work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    if (error instanceof DatabaseError) {
      // oxlint-disable-next-line no-console
      console.error('データベースエラー', error.cause)
      return
    }
    if (error instanceof MailError) {
      // oxlint-disable-next-line no-console
      console.error('メールエラー', error.cause)
      return
    }
    // oxlint-disable-next-line no-console
    console.error('想定外のエラー', error)
  }
}
