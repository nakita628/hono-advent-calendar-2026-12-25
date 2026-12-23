import type * as z from 'zod'

/**
 * API の Hono アプリ・handler・ミドルウェアに渡す型引数（`new OpenAPIHono<Env>()`、
 * `RouteHandler<typeof route, Env>`、`createMiddleware<Env>`）。
 *
 * `auth` ミドルウェアがアクセストークンを検証（または更新）して `userId` を設定するので、handler は
 * ログイン中のユーザーを `c.var.userId` で読む。値には `UserId` のブランドが付いていて、usecase も
 * 同じブランドを求める。渡せるのはミドルウェアが検証した ID だけで、ほかのもの（メールアドレスや
 * トークンの ID）を渡すと型エラーになる。
 */
export type Env = {
  Variables: {
    /** ログイン中のユーザーの ID。公開でないすべての操作で `auth` ミドルウェアが設定する。 */
    userId: string & z.$brand<'UserId'>
  }
}
