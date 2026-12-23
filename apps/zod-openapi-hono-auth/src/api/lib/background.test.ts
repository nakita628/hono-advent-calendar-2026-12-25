import { executionCtx, settleBackground } from '@test/http'
import { Hono } from 'hono'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, MailError } from '@/api/errors'

import { runAfterResponse } from './background'

/** `work` を応答の後に回す handler に、リクエストを 1 つ送る。 */
async function request(work: () => Promise<void>) {
  const app = new Hono()
  app.get('/', (c) => {
    runAfterResponse(c, work)
    return c.body(null, 202)
  })
  return app.request('/', {}, {}, executionCtx)
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('runAfterResponse', () => {
  test('仕事が終わるのを待たずに応答を返し、仕事はその後も続く', async () => {
    const gate = Promise.withResolvers<void>()
    const finished = vi.fn()
    const res = await request(async () => {
      await gate.promise
      finished()
    })
    expect(res.status).toBe(202)
    expect(finished).not.toHaveBeenCalled()

    gate.resolve()
    await settleBackground()
    expect(finished).toHaveBeenCalledOnce()
    expect(console.error).not.toHaveBeenCalled()
  })

  test.each([
    [
      'DatabaseError',
      new DatabaseError({ cause: 'D1 is down' }),
      'データベースエラー',
      'D1 is down',
    ],
    [
      'MailError',
      new MailError({ cause: { name: 'validation_error' } }),
      'メールエラー',
      { name: 'validation_error' },
    ],
  ])(
    '%s は原因をログに出す。応答は変わらず、待っている仕事も失敗しない',
    async (_name, failure, message, cause) => {
      const res = await request(() => Promise.reject(failure))
      expect(res.status).toBe(202)
      await expect(settleBackground()).resolves.toBeUndefined()
      expect(console.error).toHaveBeenCalledExactlyOnceWith(message, cause)
    },
  )

  test('想定外のエラーは、エラーそのものをログに出す', async () => {
    const failure = new TypeError('a bug')
    await request(() => Promise.reject(failure))
    await expect(settleBackground()).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalledExactlyOnceWith('想定外のエラー', failure)
  })

  test('Promise を返す前に投げられたエラーもログに出す', async () => {
    const failure = new TypeError('a bug')
    const res = await request(() => {
      throw failure
    })
    expect(res.status).toBe(202)
    await settleBackground()
    expect(console.error).toHaveBeenCalledExactlyOnceWith('想定外のエラー', failure)
  })
})
