import { enableTotp, makeTotpCode, signUp } from '@test/users'
import { eq } from 'drizzle-orm'
import { assert, describe, expect, test, vi } from 'vite-plus/test'

import {
  DatabaseError,
  ForeignKeyConstraintError,
  InvalidTokenError,
  TooManyRequestsError,
  UnauthorizedError,
} from '@/api/errors'
import { db } from '@/api/infra'
import * as JwtService from '@/api/services/jwt'
import * as PasswordService from '@/api/services/passwords'
import * as RefreshTokenService from '@/api/services/refreshTokens'
import { userRefreshToken, userRefreshTokenFamily } from '@/db'

import { createSessionSecondFactor } from './secondFactors'
import { createSession, deleteSession, refreshSession } from './sessions'
import { deleteMe } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

/** 時計を NOW で止める。`passTime` で進める。 */
function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
}

function passTime(milliseconds: number) {
  vi.setSystemTime(Date.now() + milliseconds)
}

/** 更新が失敗した理由。`expired` か `invalid`、別のエラーならそのエラー自体。 */
async function readFailure(refreshToken: string) {
  const error = await refreshSession({ refreshToken }).then(
    () => undefined,
    (caught: unknown) => caught,
  )
  return error instanceof InvalidTokenError ? error.reason : error
}

/** データベースにあるログイン（系列）の ID。 */
async function readFamilyIds() {
  const rows = await db.select({ id: userRefreshTokenFamily.id }).from(userRefreshTokenFamily)
  return rows.map((row) => row.id)
}

describe('createSession', () => {
  test('正しいメールアドレスとパスワードでログインできる（トークンはそのユーザーのもの）', async () => {
    const signup = await signUp(taro)
    const session = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    assert(session.type === 'session')
    expect(session.user).toStrictEqual(signup.user)
    await expect(
      JwtService.verifyAccessToken({ token: session.accessToken }),
    ).resolves.toMatchObject({ userId: signup.user.id })
    await expect(
      JwtService.verifyRefreshToken({ token: session.refreshToken }),
    ).resolves.toMatchObject({ userId: signup.user.id })
  })

  test('どちらのトークンも、同じログイン（端末）を示す。User-Agent はそのログインに残る', async () => {
    await signUp(taro)
    const session = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: 'Mozilla/5.0',
    })
    assert(session.type === 'session')
    const { deviceId } = await JwtService.verifyAccessToken({ token: session.accessToken })
    const { familyId } = await JwtService.verifyRefreshToken({ token: session.refreshToken })
    expect(deviceId).toBe(familyId)
    await expect(
      db
        .select({ userAgent: userRefreshTokenFamily.userAgent })
        .from(userRefreshTokenFamily)
        .where(eq(userRefreshTokenFamily.id, deviceId)),
    ).resolves.toStrictEqual([{ userAgent: 'Mozilla/5.0' }])
  })

  test('ログインごとに別の系列になる（もう一度ログインしても最初のログインは終わらない）', async () => {
    const signup = await signUp(taro)
    const session = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    assert(session.type === 'session')
    await expect(readFamilyIds()).resolves.toHaveLength(2)
    await expect(refreshSession({ refreshToken: signup.refreshToken })).resolves.toBeDefined()
    await expect(refreshSession({ refreshToken: session.refreshToken })).resolves.toBeDefined()
  })

  test('パスワードが違うと UnauthorizedError になる', async () => {
    await signUp(taro)
    await expect(
      createSession({ email: taro.email, password: 'wrong-horse', userAgent: undefined }),
    ).rejects.toStrictEqual(new UnauthorizedError('メールアドレスまたはパスワードが違います。'))
  })

  test('知らないメールアドレスも同じ UnauthorizedError になり、その場合もパスワードを 1 回ハッシュする', async () => {
    const hashPassword = vi.spyOn(PasswordService, 'hashPassword')
    await expect(
      createSession({ email: 'nobody@example.com', password: 'wrong-horse', userAgent: undefined }),
    ).rejects.toStrictEqual(new UnauthorizedError('メールアドレスまたはパスワードが違います。'))
    expect(hashPassword).toHaveBeenCalledExactlyOnceWith({ password: 'wrong-horse' })
  })

  test('同じアドレスへの 11 回目からは、正しいパスワードでも受け付けない（パスワードも確かめない）', async () => {
    await signUp(taro)
    const verifyPassword = vi.spyOn(PasswordService, 'verifyPassword').mockResolvedValue(false)
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await expect(
        createSession({ email: taro.email, password: 'wrong-horse', userAgent: undefined }),
      ).rejects.toBeInstanceOf(UnauthorizedError)
    }
    await expect(
      createSession({ email: taro.email, password: taro.password, userAgent: undefined }),
    ).rejects.toStrictEqual(new TooManyRequestsError({ retryAfter: 60 }))
    expect(verifyPassword).toHaveBeenCalledTimes(10)
  })

  test('知らないアドレスも同じ回数で止まる（止まったかどうかから、登録の有無は分からない）', async () => {
    vi.spyOn(PasswordService, 'hashPassword').mockResolvedValue('$2b$10$hash')
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await expect(
        createSession({
          email: 'nobody@example.com',
          password: 'wrong-horse',
          userAgent: undefined,
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError)
    }
    await expect(
      createSession({ email: 'nobody@example.com', password: 'wrong-horse', userAgent: undefined }),
    ).rejects.toStrictEqual(new TooManyRequestsError({ retryAfter: 60 }))
  })

  test('退会したユーザーはログインできない', async () => {
    const signup = await signUp(taro)
    await deleteMe({ userId: signup.user.id })
    await expect(
      createSession({ email: taro.email, password: taro.password, userAgent: undefined }),
    ).rejects.toBeInstanceOf(UnauthorizedError)
  })

  test('2 段階認証が有効なユーザーは、まだログインにならない: 2 段階目のトークンだけを返す', async () => {
    const signup = await signUp(taro)
    await enableTotp(signup.user.id)
    const session = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    expect(session).toStrictEqual({
      type: 'second-factor',
      secondFactor: 'totp',
      secondFactorToken: expect.any(String),
    })
    assert(session.type === 'second-factor')
    await expect(
      JwtService.verifySecondFactorToken({ token: session.secondFactorToken }),
    ).resolves.toStrictEqual({ userId: signup.user.id })
    // ログイン（系列）は、登録のときの 1 つのまま。
    await expect(readFamilyIds()).resolves.toHaveLength(1)
  })

  test('2 段階目のトークンは、アクセストークンとしてもリフレッシュトークンとしても通らない', async () => {
    const signup = await signUp(taro)
    await enableTotp(signup.user.id)
    const session = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    assert(session.type === 'second-factor')
    await expect(
      JwtService.verifyAccessToken({ token: session.secondFactorToken }),
    ).rejects.toBeInstanceOf(InvalidTokenError)
    expect(await readFailure(session.secondFactorToken)).toBe('invalid')
  })

  test('2 段階認証が有効でも、パスワードが違えば 2 段階目のトークンは出さない', async () => {
    const signup = await signUp(taro)
    await enableTotp(signup.user.id)
    await expect(
      createSession({ email: taro.email, password: 'wrong-horse', userAgent: undefined }),
    ).rejects.toStrictEqual(new UnauthorizedError('メールアドレスまたはパスワードが違います。'))
  })

  test('2 段階目を通ると、ログインした後は totpEnabled が true のユーザーになる', async () => {
    freezeTime()
    const signup = await signUp(taro)
    const totp = await enableTotp(signup.user.id)
    passTime(30_000)
    const first = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    assert(first.type === 'second-factor')
    const session = await createSessionSecondFactor({
      secondFactorToken: first.secondFactorToken,
      code: makeTotpCode(totp.secret),
      userAgent: undefined,
    })
    expect(session.user).toStrictEqual({ ...signup.user, totpEnabled: true })
  })
})

describe('refreshSession', () => {
  test('新しいアクセストークンを発行し、リフレッシュトークンを置き換える', async () => {
    freezeTime()
    const signup = await signUp(taro)
    passTime(60_000)
    const refreshed = await refreshSession({ refreshToken: signup.refreshToken })
    expect(refreshed.userId).toBe(signup.user.id)
    expect(refreshed.refreshToken).not.toBe(signup.refreshToken)
    await expect(
      JwtService.verifyAccessToken({ token: refreshed.accessToken }),
    ).resolves.toStrictEqual({ userId: signup.user.id, deviceId: refreshed.deviceId })
  })

  test('更新しても、同じ端末のまま', async () => {
    freezeTime()
    const signup = await signUp(taro)
    const { deviceId } = await JwtService.verifyAccessToken({ token: signup.accessToken })
    passTime(60_000)
    const first = await refreshSession({ refreshToken: signup.refreshToken })
    // 同時に送ったリクエストは、同じ（置き換えられたばかりの）トークンを持っている。
    const second = await refreshSession({ refreshToken: signup.refreshToken })
    for (const refreshed of [first, second]) {
      expect(refreshed.deviceId).toBe(deviceId)
      await expect(
        JwtService.verifyAccessToken({ token: refreshed.accessToken }),
      ).resolves.toStrictEqual({ userId: signup.user.id, deviceId })
    }
  })

  test('更新は続けられる（新しいリフレッシュトークンで、同じログインのまま次の更新ができる）', async () => {
    freezeTime()
    const signup = await signUp(taro)
    passTime(60_000)
    const first = await refreshSession({ refreshToken: signup.refreshToken })
    passTime(60_000)
    const second = await refreshSession({ refreshToken: first.refreshToken })
    expect(second.refreshToken).not.toBe(first.refreshToken)
    await expect(readFamilyIds()).resolves.toHaveLength(1)
  })

  test('置き換えられた直後のトークンには、まったく同じトークンを返す（同時に送られたリクエスト）', async () => {
    freezeTime()
    const signup = await signUp(taro)
    passTime(60_000)
    const first = await refreshSession({ refreshToken: signup.refreshToken })
    passTime(30_000)
    const second = await refreshSession({ refreshToken: signup.refreshToken })
    expect(second.refreshToken).toBe(first.refreshToken)
  })

  test('同時の 2 つの更新は、どちらも同じリフレッシュトークンで通る', async () => {
    const signup = await signUp(taro)
    const [first, second] = await Promise.all([
      refreshSession({ refreshToken: signup.refreshToken }),
      refreshSession({ refreshToken: signup.refreshToken }),
    ])
    expect(second.refreshToken).toBe(first.refreshToken)
  })

  test('置き換えから時間のたったトークンは盗まれたとみなす（ログイン全体を失効させ、警告を出す）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    freezeTime()
    const signup = await signUp(taro)
    passTime(60_000)
    const refreshed = await refreshSession({ refreshToken: signup.refreshToken })
    passTime(31_000)
    expect(await readFailure(signup.refreshToken)).toBe('invalid')
    expect(await readFailure(refreshed.refreshToken)).toBe('invalid')
    await expect(readFamilyIds()).resolves.toStrictEqual([])
    const claims = await JwtService.verifyRefreshToken({ token: signup.refreshToken })
    expect(warn).toHaveBeenCalledExactlyOnceWith('リフレッシュトークンの再利用を検知', {
      userId: signup.user.id,
      familyId: claims.familyId,
    })
  })

  test('2 回置き換えられたトークンは、猶予の時間内でも再利用になる', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const signup = await signUp(taro)
    const first = await refreshSession({ refreshToken: signup.refreshToken })
    await refreshSession({ refreshToken: first.refreshToken })
    expect(await readFailure(signup.refreshToken)).toBe('invalid')
    await expect(readFamilyIds()).resolves.toStrictEqual([])
  })

  test('再利用で失効するのはそのログインだけ（別の端末のログインは残る）', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const signup = await signUp(taro)
    const other = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    assert(other.type === 'session')
    const first = await refreshSession({ refreshToken: signup.refreshToken })
    await refreshSession({ refreshToken: first.refreshToken })
    expect(await readFailure(signup.refreshToken)).toBe('invalid')
    await expect(refreshSession({ refreshToken: other.refreshToken })).resolves.toBeDefined()
  })

  test('終わらせたログイン（ログアウト）のトークンは invalid になる', async () => {
    const signup = await signUp(taro)
    await deleteSession({ refreshToken: signup.refreshToken })
    expect(await readFailure(signup.refreshToken)).toBe('invalid')
  })

  test('トークンでない文字列は invalid になる', async () => {
    expect(await readFailure('not-a-jwt')).toBe('invalid')
  })

  test('アクセストークンでは更新できない', async () => {
    const signup = await signUp(taro)
    expect(await readFailure(signup.accessToken)).toBe('invalid')
  })

  test('7 日間使われなかったリフレッシュトークンは expired になる', async () => {
    freezeTime()
    const signup = await signUp(taro)
    passTime(7 * DAY - 1000)
    await expect(
      JwtService.verifyRefreshToken({ token: signup.refreshToken }),
    ).resolves.toBeDefined()
    passTime(1000)
    expect(await readFailure(signup.refreshToken)).toBe('expired')
  })

  test('更新を続けていても、ログインは開始から 30 日で終わる', async () => {
    freezeTime()
    const signup = await signUp(taro)
    const tokens = [signup.refreshToken]
    // 6・12・18・24 日目。どのトークンも 7 日が過ぎる前に使う。
    for (const _refresh of [1, 2, 3, 4]) {
      passTime(6 * DAY)
      const refreshed = await refreshSession({ refreshToken: tokens.at(-1) ?? '' })
      tokens.push(refreshed.refreshToken)
    }
    // 30 日目の 1 秒前はまだ更新できるが、新しいトークンはログインと同時に切れる。
    passTime(6 * DAY - 1000)
    const last = await refreshSession({ refreshToken: tokens.at(-1) ?? '' })
    passTime(1000)
    expect(await readFailure(last.refreshToken)).toBe('expired')
  })

  test('DB が終了としているログインは、トークンの内容にかかわらず expired になる', async () => {
    const signup = await signUp(taro)
    await db.update(userRefreshTokenFamily).set({ expiresAt: new Date(Date.now() - 1000) })
    expect(await readFailure(signup.refreshToken)).toBe('expired')
  })

  test('DB が期限切れとしているトークンは、トークンの内容にかかわらず expired になる', async () => {
    const signup = await signUp(taro)
    await db.update(userRefreshToken).set({ expiresAt: new Date(Date.now() - 1000) })
    expect(await readFailure(signup.refreshToken)).toBe('expired')
  })

  test('読み取りと書き込みの間に終わらせたログイン（外部キーが失敗する）は invalid になる', async () => {
    const signup = await signUp(taro)
    const readFamily = RefreshTokenService.readRefreshTokenFamily
    vi.spyOn(RefreshTokenService, 'readRefreshTokenFamily').mockImplementation(async (input) => {
      const family = await readFamily(input)
      await db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.id, input.familyId))
      return family
    })
    const rotate = vi.spyOn(RefreshTokenService, 'createRotatedRefreshToken')
    expect(await readFailure(signup.refreshToken)).toBe('invalid')
    await expect(rotate.mock.results[0]?.value).rejects.toBeInstanceOf(ForeignKeyConstraintError)
  })

  test('返すトークンが見つからないローテーションは invalid になる', async () => {
    const signup = await signUp(taro)
    vi.spyOn(RefreshTokenService, 'createRotatedRefreshToken').mockResolvedValue(undefined)
    expect(await readFailure(signup.refreshToken)).toBe('invalid')
  })

  test('ローテーションの DatabaseError はそのまま投げる', async () => {
    const signup = await signUp(taro)
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(RefreshTokenService, 'createRotatedRefreshToken').mockRejectedValue(failure)
    expect(await readFailure(signup.refreshToken)).toBe(failure)
  })
})

describe('deleteSession', () => {
  test('リフレッシュトークンのログインを終わらせる（もう更新できない）', async () => {
    const signup = await signUp(taro)
    await expect(deleteSession({ refreshToken: signup.refreshToken })).resolves.toBeUndefined()
    await expect(readFamilyIds()).resolves.toStrictEqual([])
  })

  test('トークンがすでにローテーションされていても、ログインを終わらせる', async () => {
    const signup = await signUp(taro)
    const refreshed = await refreshSession({ refreshToken: signup.refreshToken })
    await deleteSession({ refreshToken: signup.refreshToken })
    expect(await readFailure(refreshed.refreshToken)).toBe('invalid')
  })

  test('ほかの端末のログインは残る', async () => {
    const signup = await signUp(taro)
    const other = await createSession({
      email: taro.email,
      password: taro.password,
      userAgent: undefined,
    })
    assert(other.type === 'session')
    await deleteSession({ refreshToken: signup.refreshToken })
    await expect(refreshSession({ refreshToken: other.refreshToken })).resolves.toBeDefined()
  })

  test('Cookie が無くても成功する（終わらせるものが無い）', async () => {
    await signUp(taro)
    await expect(deleteSession({ refreshToken: undefined })).resolves.toBeUndefined()
    await expect(readFamilyIds()).resolves.toHaveLength(1)
  })

  test('検証に通らないトークンでも成功する（終わらせるものが無い）', async () => {
    await signUp(taro)
    await expect(deleteSession({ refreshToken: 'not-a-jwt' })).resolves.toBeUndefined()
    await expect(readFamilyIds()).resolves.toHaveLength(1)
  })

  test('トークンに関するものでないエラーはそのまま投げる', async () => {
    const failure = new Error('unexpected')
    vi.spyOn(JwtService, 'verifyRefreshToken').mockRejectedValue(failure)
    await expect(deleteSession({ refreshToken: 'any' })).rejects.toBe(failure)
  })
})
