// テストするときの Worker の入口。ビルドしたアプリ（index.js）を読み込み、カバレッジを返す道だけを
// 足す。アプリが起動できなかったときは、本番なら Worker がデプロイできない。ここでは、その理由を応答に
// して返す。
const started = await import('./index.js').then(
  (module) => ({ worker: module.default }),
  (error) => ({ error }),
)

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/api/__coverage__') {
      return Response.json(globalThis.__coverage__)
    }
    return started.worker === undefined
      ? new Response(String(started.error), { status: 500 })
      : started.worker.fetch(request, env, ctx)
  },
  scheduled(controller, env, ctx) {
    return started.worker.scheduled(controller, env, ctx)
  },
}
