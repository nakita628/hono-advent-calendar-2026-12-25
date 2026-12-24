/**
 * API の Hono アプリ・handler・ミドルウェアに渡す型引数
 * （`new OpenAPIHono<Env>()`、`RouteHandler<typeof route, Env>`、`createMiddleware<Env>`）。
 *
 * `auth` ミドルウェアがアクセストークンを検証（または更新）して `userId` と `deviceId` を設定する
 * ので、handler はログイン中のユーザーと端末を `c.var` から読む。
 */
export type Env = {
  Variables: {
    /** ログイン中のユーザーの ID。公開でないすべての操作で `auth` ミドルウェアが設定する。 */
    userId: string
    /** この端末の ID。公開でないすべての操作で `auth` ミドルウェアが設定する。 */
    deviceId: string
    /**
     * リクエストを送ったブラウザの User-Agent（先頭の 512 文字）。送ってこなければ undefined。
     * すべての操作で `clientInfo` ミドルウェアが設定する。
     */
    userAgent: string | undefined
  }
}
