import {
  DELETED_SESSION_COOKIES,
  internalServerProblem,
  login,
  send,
  tooManyRequestsProblem,
  unauthorizedProblem,
  validationProblem,
} from '@test/http'
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import {
  ConflictError,
  DatabaseError,
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
} from '@/api/errors'
import * as DeviceUseCase from '@/api/usecases'
import * as SecondFactorUseCase from '@/api/usecases'
import * as UserUseCase from '@/api/usecases'

vi.mock('@/api/usecases')

/** コードが違うときに返す problem document。 */
function forbiddenProblem(detail: string) {
  return {
    type: '/problems/forbidden',
    title: 'Forbidden',
    status: 403,
    detail,
    instance: '/api/me/totp',
  }
}

/** 2 段階認証のいまの状態に合わないリクエストに返す problem document。 */
function conflictProblem(detail: string) {
  return {
    type: '/problems/conflict',
    title: 'Conflict',
    status: 409,
    detail,
    instance: '/api/me/totp',
  }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/me', () => {
  test('200: アクセストークンのユーザーを返し、キャッシュさせない', async () => {
    const { userId, cookies } = await login()
    const user = { id: userId, name: 'Taro', email: 'taro@example.com', totpEnabled: true }
    vi.mocked(UserUseCase.readMe).mockResolvedValue(user)
    const res = await send('GET', '/api/me', { cookies })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toStrictEqual(user)
    expect(UserUseCase.readMe).toHaveBeenCalledExactlyOnceWith({ userId })
  })

  test('UnauthorizedError（退会済み）: 401 の problem を返し、2 つの Cookie を消す', async () => {
    const { cookies } = await login()
    vi.mocked(UserUseCase.readMe).mockRejectedValue(new UnauthorizedError('ログインしていません。'))
    const res = await send('GET', '/api/me', { cookies })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem('/api/me'))
  })

  test('DatabaseError: 500 の problem を返し、Cookie は残す（障害でログアウトさせない）', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(UserUseCase.readMe).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('GET', '/api/me', { cookies })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })
})

describe('DELETE /api/me', () => {
  test('204: アクセストークンのユーザーを退会させ、2 つの Cookie を消す', async () => {
    const { userId, cookies } = await login()
    const res = await send('DELETE', '/api/me', { cookies })
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    expect(UserUseCase.deleteMe).toHaveBeenCalledExactlyOnceWith({ userId })
  })

  test('DatabaseError: 500 の problem を返し、Cookie は残す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(UserUseCase.deleteMe).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('DELETE', '/api/me', { cookies })
    expect(res.status).toBe(500)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })

  test('未ログイン: 401 の problem を返し、usecase は呼ばない', async () => {
    const res = await send('DELETE', '/api/me')
    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem('/api/me'))
    expect(UserUseCase.deleteMe).not.toHaveBeenCalled()
  })

  test('別サイトからの退会は usecase の前に 403 で止める', async () => {
    const { cookies } = await login()
    const res = await send('DELETE', '/api/me', {
      cookies,
      headers: { Origin: 'https://evil.example' },
    })
    expect(res.status).toBe(403)
    expect(UserUseCase.deleteMe).not.toHaveBeenCalled()
  })
})

describe('GET /api/me/devices', () => {
  test('200: 端末の一覧を返し、キャッシュさせない。日時は ISO 8601 の文字列になる', async () => {
    const { userId, deviceId, cookies } = await login()
    const device = {
      id: deviceId,
      name: 'Chrome（macOS）',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      lastUsedAt: new Date('2026-12-02T00:00:00.000Z'),
      current: true,
    }
    vi.mocked(DeviceUseCase.readDevices).mockResolvedValue([device])
    const res = await send('GET', '/api/me/devices', { cookies })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toStrictEqual([
      {
        ...device,
        createdAt: '2026-12-01T00:00:00.000Z',
        lastUsedAt: '2026-12-02T00:00:00.000Z',
      },
    ])
    expect(DeviceUseCase.readDevices).toHaveBeenCalledExactlyOnceWith({ userId, deviceId })
  })

  test('DatabaseError: 500 の problem を返す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(DeviceUseCase.readDevices).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('GET', '/api/me/devices', { cookies })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me/devices'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })
})

describe('DELETE /api/me/devices', () => {
  test('204: この端末を残して、ほかの端末をログアウトさせる。この端末の Cookie は残す', async () => {
    const { userId, deviceId, cookies } = await login()
    const res = await send('DELETE', '/api/me/devices', { cookies })
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    expect(DeviceUseCase.deleteOtherDevices).toHaveBeenCalledExactlyOnceWith({ userId, deviceId })
  })

  test('DatabaseError: 500 の problem を返す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(DeviceUseCase.deleteOtherDevices).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('DELETE', '/api/me/devices', { cookies })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me/devices'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })
})

describe('DELETE /api/me/devices/{id}', () => {
  const path = '/api/me/devices/rf9a2b3c4d5e6f7g8h9i0j1k'

  test('204: 選んだ端末をログアウトさせる', async () => {
    const { userId, cookies } = await login()
    const res = await send('DELETE', path, { cookies })
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    expect(DeviceUseCase.deleteDevice).toHaveBeenCalledExactlyOnceWith({
      userId,
      deviceId: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    })
  })

  test('ID の形が違う: 422 の problem を返し、usecase は呼ばない', async () => {
    const { cookies } = await login()
    const res = await send('DELETE', '/api/me/devices/NOT-AN-ID', { cookies })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toStrictEqual(
      validationProblem('/api/me/devices/NOT-AN-ID', [
        { field: 'id', message: '端末 ID の形式が正しくありません' },
      ]),
    )
    expect(DeviceUseCase.deleteDevice).not.toHaveBeenCalled()
  })

  test('別サイトからのリクエストは usecase の前に 403 で止める', async () => {
    const { cookies } = await login()
    const res = await send('DELETE', path, { cookies, headers: { Origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
    expect(DeviceUseCase.deleteDevice).not.toHaveBeenCalled()
  })

  test('DatabaseError: 500 の problem を返す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(DeviceUseCase.deleteDevice).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('DELETE', path, { cookies })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem(path))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })
})

describe('POST /api/me/totp', () => {
  const setup = {
    secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
    uri: 'otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30',
  }

  test('201: 秘密と鍵 URI を返し、キャッシュさせない', async () => {
    const { userId, cookies } = await login()
    vi.mocked(SecondFactorUseCase.createTotp).mockResolvedValue(setup)
    const res = await send('POST', '/api/me/totp', { cookies })
    expect(res.status).toBe(201)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(setup)
    expect(SecondFactorUseCase.createTotp).toHaveBeenCalledExactlyOnceWith({ userId })
  })

  test('ConflictError（すでに有効）: 409 の problem を返す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.createTotp).mockRejectedValue(
      new ConflictError('2 段階認証はすでに有効です。'),
    )
    const res = await send('POST', '/api/me/totp', { cookies })
    expect(res.status).toBe(409)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    await expect(res.json()).resolves.toStrictEqual(conflictProblem('2 段階認証はすでに有効です。'))
  })

  test('UnauthorizedError（退会済み）: 401 の problem を返し、2 つの Cookie を消す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.createTotp).mockRejectedValue(
      new UnauthorizedError('ログインしていません。'),
    )
    const res = await send('POST', '/api/me/totp', { cookies })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual(DELETED_SESSION_COOKIES)
    await expect(res.json()).resolves.toStrictEqual(unauthorizedProblem('/api/me/totp'))
  })

  test('DatabaseError: 500 の problem を返す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(SecondFactorUseCase.createTotp).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('POST', '/api/me/totp', { cookies })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me/totp'))
    expect(console.error).toHaveBeenCalledExactlyOnceWith('データベースエラー', cause)
  })
})

describe('PUT /api/me/totp', () => {
  const recoveryCodes = ['JBSW-Y3DP-EHPK-3PXP', 'KRSX-G5BA-ONSW-G4TF']

  test('200: リカバリーコードを返し、キャッシュさせない', async () => {
    const { userId, cookies } = await login()
    vi.mocked(SecondFactorUseCase.updateTotp).mockResolvedValue({ recoveryCodes })
    const res = await send('PUT', '/api/me/totp', { json: { code: ' 492039 ' }, cookies })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toStrictEqual({ recoveryCodes })
    expect(SecondFactorUseCase.updateTotp).toHaveBeenCalledExactlyOnceWith({
      userId,
      code: '492039',
    })
  })

  test('ForbiddenError（コードが違う）: 403 の problem を返し、Cookie は残す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.updateTotp).mockRejectedValue(
      new ForbiddenError('コードが違います。'),
    )
    const res = await send('PUT', '/api/me/totp', { json: { code: '492039' }, cookies })
    expect(res.status).toBe(403)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.getSetCookie()).toStrictEqual([])
    await expect(res.json()).resolves.toStrictEqual(forbiddenProblem('コードが違います。'))
  })

  test('ConflictError（進行中の設定が無い）: 409 の problem を返す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.updateTotp).mockRejectedValue(
      new ConflictError('進行中の設定がありません。もう一度始めてください。'),
    )
    const res = await send('PUT', '/api/me/totp', { json: { code: '492039' }, cookies })
    expect(res.status).toBe(409)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    await expect(res.json()).resolves.toStrictEqual(
      conflictProblem('進行中の設定がありません。もう一度始めてください。'),
    )
  })

  test('DatabaseError: 500 の problem を返す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(SecondFactorUseCase.updateTotp).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('PUT', '/api/me/totp', { json: { code: '492039' }, cookies })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me/totp'))
  })

  test('6 桁の数字でないコード: 422 の problem を返し、usecase は呼ばない', async () => {
    const { cookies } = await login()
    const res = await send('PUT', '/api/me/totp', { json: { code: '49203a' }, cookies })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toStrictEqual(
      validationProblem('/api/me/totp', [
        { field: 'code', message: '6桁のコードを入力してください' },
      ]),
    )
    expect(SecondFactorUseCase.updateTotp).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/me/totp', () => {
  test('204: ヘッダーのコードで 2 段階認証を無効にする。ログインはそのまま', async () => {
    const { userId, cookies } = await login()
    const res = await send('DELETE', '/api/me/totp', {
      cookies,
      headers: { 'Second-Factor-Code': 'jbsw-y3dp-ehpk-3pxp' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.getSetCookie()).toStrictEqual([])
    expect(SecondFactorUseCase.deleteTotp).toHaveBeenCalledExactlyOnceWith({
      userId,
      code: 'JBSW-Y3DP-EHPK-3PXP',
    })
  })

  test('ForbiddenError（コードが違う）: 403 の problem を返す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.deleteTotp).mockRejectedValue(
      new ForbiddenError('コードが違います。'),
    )
    const res = await send('DELETE', '/api/me/totp', {
      cookies,
      headers: { 'Second-Factor-Code': '492039' },
    })
    expect(res.status).toBe(403)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    await expect(res.json()).resolves.toStrictEqual(forbiddenProblem('コードが違います。'))
  })

  test('ConflictError（有効ではない）: 409 の problem を返す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.deleteTotp).mockRejectedValue(
      new ConflictError('2 段階認証は有効ではありません。'),
    )
    const res = await send('DELETE', '/api/me/totp', {
      cookies,
      headers: { 'Second-Factor-Code': '492039' },
    })
    expect(res.status).toBe(409)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    await expect(res.json()).resolves.toStrictEqual(
      conflictProblem('2 段階認証は有効ではありません。'),
    )
  })

  test('TooManyRequestsError: 429 の problem を、待つ秒数（Retry-After）付きで返す', async () => {
    const { cookies } = await login()
    vi.mocked(SecondFactorUseCase.deleteTotp).mockRejectedValue(
      new TooManyRequestsError({ retryAfter: 60 }),
    )
    const res = await send('DELETE', '/api/me/totp', {
      cookies,
      headers: { 'Second-Factor-Code': '492039' },
    })
    expect(res.status).toBe(429)
    expect(res.headers.get('Content-Type')).toBe('application/problem+json')
    expect(res.headers.get('Retry-After')).toBe('60')
    await expect(res.json()).resolves.toStrictEqual(tooManyRequestsProblem('/api/me/totp'))
  })

  test('DatabaseError: 500 の problem を返す', async () => {
    const { cookies } = await login()
    const cause = new Error('D1 is down')
    vi.mocked(SecondFactorUseCase.deleteTotp).mockRejectedValue(new DatabaseError({ cause }))
    const res = await send('DELETE', '/api/me/totp', {
      cookies,
      headers: { 'Second-Factor-Code': '492039' },
    })
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toStrictEqual(internalServerProblem('/api/me/totp'))
  })

  test('ヘッダーが無い: 422 の problem を返し、usecase は呼ばない', async () => {
    const { cookies } = await login()
    const res = await send('DELETE', '/api/me/totp', { cookies })
    expect(res.status).toBe(422)
    await expect(res.json()).resolves.toMatchObject({ type: '/problems/validation-failed' })
    expect(SecondFactorUseCase.deleteTotp).not.toHaveBeenCalled()
  })
})
