import { OpenAPIHono } from '@hono/zod-openapi'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'

import { DatabaseError } from '@/api/errors'
import {
  deleteMeDevicesIdRouteHandler,
  deleteMeDevicesRouteHandler,
  deleteMeRouteHandler,
  deleteMeTotpRouteHandler,
  deleteSessionRouteHandler,
  getMeDevicesRouteHandler,
  getMeRouteHandler,
  getOauthGithubCallbackRouteHandler,
  getOauthGithubRouteHandler,
  getOauthGoogleCallbackRouteHandler,
  getOauthGoogleRouteHandler,
  getWellKnownJwksJsonRouteHandler,
  postEmailVerificationsRouteHandler,
  postMeTotpRouteHandler,
  postPasswordResetsRouteHandler,
  postSessionRouteHandler,
  postSessionSecondFactorRouteHandler,
  postUsersRouteHandler,
  putMeTotpRouteHandler,
  putPasswordRouteHandler,
} from '@/api/handlers'
import type { Env } from '@/api/lib'
import { auth, clientInfo } from '@/api/middleware'
import {
  deleteMeDevicesIdRoute,
  deleteMeDevicesRoute,
  deleteMeRoute,
  deleteMeTotpRoute,
  deleteSessionRoute,
  getMeDevicesRoute,
  getMeRoute,
  getOauthGithubCallbackRoute,
  getOauthGithubRoute,
  getOauthGoogleCallbackRoute,
  getOauthGoogleRoute,
  getWellKnownJwksJsonRoute,
  postEmailVerificationsRoute,
  postMeTotpRoute,
  postPasswordResetsRoute,
  postSessionRoute,
  postSessionSecondFactorRoute,
  postUsersRoute,
  putMeTotpRoute,
  putPasswordRoute,
} from '@/api/routes'

export const app = new OpenAPIHono<Env>({
  defaultHook: (result, c) => {
    if (!result.success) {
      return c.json(
        {
          type: '/problems/validation-failed',
          title: 'Validation Failed',
          status: 422,
          detail: 'リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。',
          instance: c.req.path,
          errors: result.error.issues.map(
            (issue) => ({ field: issue.path.join('.'), message: issue.message }) as const,
          ),
        } as const,
        422,
        { 'Content-Type': 'application/problem+json' },
      )
    }
    return undefined
  },
})

// アクセストークンとリフレッシュトークンはブラウザが自動で送る（Cookie）。そのため、何かを
// 変更するリクエストはこのオリジンから来たものでなければならない。Cookie はすでに
// `SameSite=Strict` で、`csrf()` はそのうえで `Sec-Fetch-Site` / `Origin` を確かめる。
app.use(csrf())

// ログインした端末の記録に使う User-Agent を、handler に渡す。
app.use('/api/*', clientInfo)

// /api 配下は、ミドルウェアが公開の操作として挙げたものを除き、ログイン中のユーザーが必要。
// トークンの更新もミドルウェアが行うので、handler はトークンを扱わない。
app.use('/api/*', auth)

// handler が `instanceof` で捕まえなかったエラーはすべてここに来る。handler は知っている失敗を
// それぞれの応答（401・403・409・429・リダイレクト）に変え、残りは投げ直す。そのため
// DatabaseError もバグも、ここで 500 になる。
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse()
  }
  if (err instanceof DatabaseError) {
    console.error('データベースエラー', err.cause)
  } else {
    console.error('想定外のエラー', err)
  }
  return c.json(
    {
      type: '/problems/internal-server-error',
      title: 'Internal Server Error',
      status: 500,
      detail: '予期しないエラーが発生しました。',
      instance: c.req.path,
    } as const,
    500,
    { 'Content-Type': 'application/problem+json' },
  )
})

// `app` はルートのままにして、エントリーが API 以外のルートを足せるようにする。API は /api 配下。
export const api = app
  .basePath('/api')
  .openapi(postEmailVerificationsRoute, postEmailVerificationsRouteHandler)
  .openapi(postUsersRoute, postUsersRouteHandler)
  .openapi(postPasswordResetsRoute, postPasswordResetsRouteHandler)
  .openapi(putPasswordRoute, putPasswordRouteHandler)
  .openapi(postSessionRoute, postSessionRouteHandler)
  .openapi(deleteSessionRoute, deleteSessionRouteHandler)
  .openapi(postSessionSecondFactorRoute, postSessionSecondFactorRouteHandler)
  .openapi(getMeRoute, getMeRouteHandler)
  .openapi(deleteMeRoute, deleteMeRouteHandler)
  .openapi(getMeDevicesRoute, getMeDevicesRouteHandler)
  .openapi(deleteMeDevicesRoute, deleteMeDevicesRouteHandler)
  .openapi(deleteMeDevicesIdRoute, deleteMeDevicesIdRouteHandler)
  .openapi(postMeTotpRoute, postMeTotpRouteHandler)
  .openapi(putMeTotpRoute, putMeTotpRouteHandler)
  .openapi(deleteMeTotpRoute, deleteMeTotpRouteHandler)
  .openapi(getOauthGithubRoute, getOauthGithubRouteHandler)
  .openapi(getOauthGithubCallbackRoute, getOauthGithubCallbackRouteHandler)
  .openapi(getOauthGoogleRoute, getOauthGoogleRouteHandler)
  .openapi(getOauthGoogleCallbackRoute, getOauthGoogleCallbackRouteHandler)
  .openapi(getWellKnownJwksJsonRoute, getWellKnownJwksJsonRouteHandler)
