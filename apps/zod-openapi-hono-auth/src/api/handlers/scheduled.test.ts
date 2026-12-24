import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError } from '@/api/errors'
import * as StaleRowUseCase from '@/api/usecases'

import { scheduledHandler } from './scheduled'

vi.mock('@/api/usecases')

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('scheduledHandler', () => {
  test('要らなくなった行を消す', async () => {
    await scheduledHandler()
    expect(StaleRowUseCase.deleteStaleRows).toHaveBeenCalledTimes(1)
    expect(console.error).not.toHaveBeenCalled()
  })

  test('失敗: エラーをログに出し、投げ直す（実行の記録に失敗として残る）', async () => {
    const failure = new DatabaseError({ cause: 'D1 is down' })
    vi.mocked(StaleRowUseCase.deleteStaleRows).mockRejectedValue(failure)
    await expect(scheduledHandler()).rejects.toBe(failure)
    expect(console.error).toHaveBeenCalledExactlyOnceWith('日次の処理に失敗しました', failure)
  })
})
