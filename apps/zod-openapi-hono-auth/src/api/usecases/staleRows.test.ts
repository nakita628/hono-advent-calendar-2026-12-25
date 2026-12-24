import { signUp } from '@test/users'
import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import * as StaleRowService from '@/api/services/staleRows'
import { userRefreshTokenFamily, users } from '@/db'

import { deleteStaleRows } from './staleRows'
import { deleteMe } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

describe('deleteStaleRows', () => {
  test('退会したユーザーを消し、有効なユーザーは残す', async () => {
    const left = await signUp(taro)
    const active = await signUp({ ...taro, email: 'hanako@example.com' })
    await deleteMe({ userId: left.user.id })
    await deleteStaleRows()
    await expect(db.select({ id: users.id }).from(users)).resolves.toStrictEqual([
      { id: active.user.id },
    ])
  })

  test('いまの時刻で期限を見る: ログインの行は 30 日たつと消える', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await signUp(taro)
    vi.setSystemTime(NOW.getTime() + 30 * DAY - 1)
    await deleteStaleRows()
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toHaveLength(1)
    vi.setSystemTime(NOW.getTime() + 30 * DAY)
    await deleteStaleRows()
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toStrictEqual([])
  })

  test('service の失敗はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(StaleRowService, 'deleteStaleRows').mockRejectedValue(failure)
    await expect(deleteStaleRows()).rejects.toBe(failure)
  })
})
