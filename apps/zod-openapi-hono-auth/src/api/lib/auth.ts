/**
 * API の Hono アプリ・handler・ミドルウェアに渡す型引数
 * （`new OpenAPIHono<Env>()`、`RouteHandler<typeof route, Env>`、`createMiddleware<Env>`）。
 *
 * `auth` ミドルウェアがアクセストークンを検証（または更新）して `userId` を設定するので、
 * handler はログイン中のユーザーを `c.var.userId` で読む。
 */
export type Env = {
  Variables: {
    /** ログイン中のユーザーの ID。公開でないすべての操作で `auth` ミドルウェアが設定する。 */
    userId: string
  }
}
