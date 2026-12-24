import { signUp } from '@test/users'
import { assert, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, InvalidTokenError } from '@/api/errors'
import * as JwtService from '@/api/services/jwt'
import * as RefreshTokenService from '@/api/services/refreshTokens'

import { deleteDevice, deleteOtherDevices, readDevices } from './devices'
import { createSession, refreshSession } from './sessions'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const HOUR = 60 * 60 * 1000
const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

/** 登録してある人が、新しい端末でログインする。 */
async function login(userAgent?: string, email = taro.email) {
  const session = await createSession({ email, password: taro.password, userAgent })
  assert(session.type === 'session')
  const { userId, deviceId } = await JwtService.verifyAccessToken({ token: session.accessToken })
  return { userId, deviceId, refreshToken: session.refreshToken }
}

beforeEach(() => {
  // 日時は NOW から始まり、テストが `passTime` で進める。
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

function passTime(milliseconds: number) {
  vi.setSystemTime(Date.now() + milliseconds)
}

describe('readDevices', () => {
  test('ログイン中の端末を、最後に使った順に返す。current が true なのは、この端末だけ', async () => {
    const { user } = await signUp({ ...taro, userAgent: SAFARI })
    passTime(HOUR)
    const current = await login(CHROME)
    await expect(readDevices(current)).resolves.toStrictEqual([
      {
        id: current.deviceId,
        name: 'Chrome（macOS）',
        createdAt: new Date('2026-12-01T01:00:00.000Z'),
        lastUsedAt: new Date('2026-12-01T01:00:00.000Z'),
        current: true,
      },
      {
        id: expect.any(String),
        name: 'Safari（iOS）',
        createdAt: NOW,
        lastUsedAt: NOW,
        current: false,
      },
    ])
    expect(current.userId).toBe(user.id)
  })

  test('トークンを更新すると、最後に使った日時だけが進む', async () => {
    const first = await signUp(taro)
    passTime(HOUR)
    const second = await login()
    passTime(HOUR)
    const refreshed = await refreshSession({ refreshToken: first.refreshToken })
    const devices = await readDevices(second)
    expect(devices).toMatchObject([
      {
        id: refreshed.deviceId,
        createdAt: NOW,
        lastUsedAt: new Date('2026-12-01T02:00:00.000Z'),
        current: false,
      },
      { id: second.deviceId, current: true },
    ])
  })

  test('User-Agent を送ってこなかった端末も、名前が分からないまま一覧に出る', async () => {
    await signUp(taro)
    const current = await login()
    const devices = await readDevices(current)
    expect(devices.map((device) => device.name)).toStrictEqual(['不明な端末', '不明な端末'])
  })

  test('service の失敗はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(RefreshTokenService, 'readRefreshTokenFamilies').mockRejectedValue(failure)
    await expect(readDevices({ userId: 'u', deviceId: 'd' })).rejects.toBe(failure)
  })
})

describe('deleteDevice', () => {
  test('選んだ端末は、トークンを更新できなくなる。ほかの端末のログインは続く', async () => {
    const first = await signUp(taro)
    const lost = await login()
    const current = await login()
    await deleteDevice({ userId: current.userId, deviceId: lost.deviceId })
    await expect(refreshSession({ refreshToken: lost.refreshToken })).rejects.toBeInstanceOf(
      InvalidTokenError,
    )
    await expect(refreshSession({ refreshToken: current.refreshToken })).resolves.toBeDefined()
    await expect(refreshSession({ refreshToken: first.refreshToken })).resolves.toBeDefined()
  })

  test('ほかの人の端末は、ID を知っていてもログアウトさせられない', async () => {
    await signUp(taro)
    await signUp({ ...taro, email: 'hanako@example.com' })
    const current = await login()
    const hanako = await login(undefined, 'hanako@example.com')
    await deleteDevice({ userId: current.userId, deviceId: hanako.deviceId })
    await expect(refreshSession({ refreshToken: hanako.refreshToken })).resolves.toBeDefined()
  })

  test('service の失敗はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(RefreshTokenService, 'deleteRefreshTokenFamily').mockRejectedValue(failure)
    await expect(deleteDevice({ userId: 'u', deviceId: 'd' })).rejects.toBe(failure)
  })
})

describe('deleteOtherDevices', () => {
  test('この端末だけを残して、ほかの端末をすべてログアウトさせる', async () => {
    const first = await signUp(taro)
    const second = await login()
    const current = await login()
    await deleteOtherDevices(current)
    for (const { refreshToken } of [first, second]) {
      await expect(refreshSession({ refreshToken })).rejects.toBeInstanceOf(InvalidTokenError)
    }
    await expect(readDevices(current)).resolves.toMatchObject([
      { id: current.deviceId, current: true },
    ])
    await expect(refreshSession({ refreshToken: current.refreshToken })).resolves.toBeDefined()
  })

  test('service の失敗はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(RefreshTokenService, 'deleteOtherRefreshTokenFamilies').mockRejectedValue(failure)
    await expect(deleteOtherDevices({ userId: 'u', deviceId: 'd' })).rejects.toBe(failure)
  })
})
