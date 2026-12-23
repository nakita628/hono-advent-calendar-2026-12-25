import { internalServerProblem, send } from '@test/http'
import { describe, expect, test, vi } from 'vite-plus/test'

import * as JwksUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

const publicJwk = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
  kid: 'key-1',
  use: 'sig',
  alg: 'EdDSA',
} as const

describe('GET /api/.well-known/jwks.json', () => {
  test('200: ログイン無しで公開鍵を返す', async () => {
    vi.mocked(JwksUseCase.readJwks).mockReturnValue({ keys: [publicJwk] })
    const res = await send('GET', '/api/.well-known/jwks.json')
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toStrictEqual({ keys: [publicJwk] })
  })

  test('誤って鍵に混ざった秘密の部分（d）は返さない', async () => {
    const leaked = { ...publicJwk, d: 'nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A' }
    vi.mocked(JwksUseCase.readJwks).mockReturnValue({ keys: [leaked] })
    const res = await send('GET', '/api/.well-known/jwks.json')
    await expect(res.json()).resolves.toStrictEqual({ keys: [publicJwk] })
  })

  test('想定外のエラー: 500 の problem を返し、エラーをログに出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new TypeError('a bug')
    vi.mocked(JwksUseCase.readJwks).mockImplementation(() => {
      throw failure
    })
    const res = await send('GET', '/api/.well-known/jwks.json')
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(
      internalServerProblem('/api/.well-known/jwks.json'),
    )
    expect(console.error).toHaveBeenCalledExactlyOnceWith('想定外のエラー', failure)
  })
})
