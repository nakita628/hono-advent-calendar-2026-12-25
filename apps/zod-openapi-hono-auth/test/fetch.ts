/**
 * 1 つのテストの間、`fetch` を偽の GitHub / Google に差し替える。通信は外に出ない。テストが
 * 挙げていない URL へのリクエストは失敗する。
 */
import { vi } from 'vite-plus/test'

/** 偽のエンドポイントの応答。JSON の本文（ステータス 200）か、Response そのもの。 */
type FakeAnswer = Response | Readonly<Record<string, unknown>> | readonly unknown[]

type SentRequest = {
  readonly url: string
  readonly method: string
  readonly headers: Headers
  readonly body: string
  readonly redirect: RequestInit['redirect']
  readonly hasSignal: boolean
}

/** 本文をテキストにする。service が送るのは JSON 文字列か URLSearchParams、または本文なし。 */
function readBody(body: RequestInit['body']) {
  if (typeof body === 'string') return body
  if (body instanceof URLSearchParams) return body.toString()
  return ''
}

/**
 * @param answers - URL ごとの応答
 * @returns 送られたリクエスト（送信順）
 */
export function stubFetch(answers: Readonly<Record<string, FakeAnswer>>) {
  const requests: SentRequest[] = []
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    requests.push({
      url: input,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: readBody(init.body),
      redirect: init.redirect,
      hasSignal: init.signal instanceof AbortSignal,
    })
    const answer = answers[input]
    if (answer === undefined) {
      return Promise.reject(new TypeError(`fetch failed: ${input}`))
    }
    return Promise.resolve(answer instanceof Response ? answer.clone() : Response.json(answer))
  })
  return requests
}
