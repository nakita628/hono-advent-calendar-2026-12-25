/**
 * すべてのテストファイルで実行される（vitest.config.ts の setupFiles）。各テストは空の
 * データベース・数え始めの回数制限・本物の時計で始まり、ファイルが終わるとそのファイルの
 * Miniflare を止める。
 */
import { afterAll, afterEach, beforeEach, vi } from 'vite-plus/test'

import { env, miniflare, rateLimitCounts } from './cloudflare-workers.ts'

beforeEach(async () => {
  rateLimitCounts.clear()
  // ほかのテーブルはすべてユーザーに属し、一緒に消える（ON DELETE CASCADE）。例外は仮登録の
  // ユーザー。まだユーザーがいないので、別に消す。
  await env.DB.batch([env.DB.prepare('DELETE FROM users'), env.DB.prepare('DELETE FROM user_tmp')])
})

afterEach(() => {
  // 時計を動かしたテスト（`vi.useFakeTimers`）の後、本物の時計に戻す。
  vi.useRealTimers()
})

afterAll(async () => {
  await miniflare.dispose()
})
