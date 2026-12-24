import { app } from '@/api'
import { scheduledHandler } from '@/api/handlers'

// Worker の入口。HTTP のリクエストは Hono の app が、1 日 1 回の定期処理は scheduledHandler が受ける。
export default { fetch: app.fetch, scheduled: scheduledHandler } satisfies ExportedHandler
