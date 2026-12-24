import { enableTotp, requestSignUp, signUp } from '@test/users'
import { describe, expect, test, vi } from 'vite-plus/test'

import { ConflictError, DatabaseError, UnauthorizedError } from '@/api/errors'
import { db } from '@/api/infra'
import * as JwtService from '@/api/services/jwt'
import * as PasswordService from '@/api/services/passwords'
import * as UserService from '@/api/services/users'
import * as UserTmpService from '@/api/services/userTmps'
import { userLoginHashedPassword, userRefreshTokenFamily, users, userTmp } from '@/db'

import { createUser, deleteMe, readMe } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

describe('createUser', () => {
  test('メールのリンクのトークンで登録を終え、同時にログインする（トークンは新しいユーザーのもの）', async () => {
    const token = await requestSignUp(taro.email)
    const session = await createUser({
      token,
      name: taro.name,
      password: taro.password,
      userAgent: 'Mozilla/5.0',
    })
    expect(session.user).toStrictEqual({
      id: expect.any(String),
      name: 'Taro',
      email: 'taro@example.com',
      totpEnabled: false,
    })
    const claims = await JwtService.verifyRefreshToken({ token: session.refreshToken })
    expect(claims.userId).toBe(session.user.id)
    await expect(
      JwtService.verifyAccessToken({ token: session.accessToken }),
    ).resolves.toStrictEqual({ userId: session.user.id, deviceId: claims.familyId })
    await expect(
      db
        .select({ id: userRefreshTokenFamily.id, userAgent: userRefreshTokenFamily.userAgent })
        .from(userRefreshTokenFamily),
    ).resolves.toStrictEqual([{ id: claims.familyId, userAgent: 'Mozilla/5.0' }])
  })

  test('パスワードそのものではなく、bcrypt のハッシュを保存する', async () => {
    await signUp(taro)
    const rows = await db
      .select({ hashedPassword: userLoginHashedPassword.loginHashedPassword })
      .from(userLoginHashedPassword)
    expect(rows).toHaveLength(1)
    await expect(
      PasswordService.verifyPassword({
        password: taro.password,
        hashedPassword: rows[0]?.hashedPassword ?? '',
      }),
    ).resolves.toBe(true)
  })

  test('知らないトークンは、パスワードをハッシュする前に UnauthorizedError になる', async () => {
    await requestSignUp(taro.email)
    const hashPassword = vi.spyOn(PasswordService, 'hashPassword')
    await expect(
      createUser({
        token: 'f'.repeat(64),
        name: taro.name,
        password: taro.password,
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
    expect(hashPassword).not.toHaveBeenCalled()
    await expect(db.select().from(users)).resolves.toStrictEqual([])
  })

  test('リンクは 24 時間の直前まで使え、24 時間ちょうどからは UnauthorizedError になる', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const expired = await requestSignUp(taro.email)
    const valid = await requestSignUp('hanako@example.com')
    vi.setSystemTime(NOW.getTime() + DAY - 1)
    await expect(
      createUser({ token: valid, name: 'Hanako', password: taro.password, userAgent: undefined }),
    ).resolves.toBeDefined()
    vi.setSystemTime(NOW.getTime() + DAY)
    await expect(
      createUser({
        token: expired,
        name: taro.name,
        password: taro.password,
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
  })

  test('リンクが使えるのは 1 回だけ: 登録を終えると、そのアドレスのどのリンクも使えない', async () => {
    const first = await requestSignUp(taro.email)
    const second = await requestSignUp(taro.email)
    await createUser({
      token: first,
      name: taro.name,
      password: taro.password,
      userAgent: undefined,
    })
    await expect(db.select().from(userTmp)).resolves.toStrictEqual([])
    for (const token of [first, second]) {
      await expect(
        createUser({ token, name: 'Other', password: 'another-horse', userAgent: undefined }),
      ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
    }
    await expect(db.select().from(users)).resolves.toHaveLength(1)
  })

  test('同じリンクで同時に 2 回登録しても、ユーザーは 1 人だけ（もう一方は ConflictError）', async () => {
    const token = await requestSignUp(taro.email)
    const results = await Promise.allSettled([
      createUser({ token, name: taro.name, password: taro.password, userAgent: undefined }),
      createUser({ token, name: taro.name, password: taro.password, userAgent: undefined }),
    ])
    expect(results.map((result) => result.status).toSorted()).toStrictEqual([
      'fulfilled',
      'rejected',
    ])
    expect(results.find((result) => result.status === 'rejected')?.reason).toStrictEqual(
      new ConflictError('このメールアドレスはすでに登録されています。'),
    )
    await expect(db.select().from(users)).resolves.toHaveLength(1)
  })

  test('メールを送ってからリンクが開かれるまでの間に登録されたアドレスは ConflictError になる', async () => {
    const token = await requestSignUp(taro.email)
    await UserService.createGithubUser({ name: 'Octo', email: taro.email, githubId: '583231' })
    await expect(
      createUser({ token, name: taro.name, password: taro.password, userAgent: undefined }),
    ).rejects.toStrictEqual(new ConflictError('このメールアドレスはすでに登録されています。'))
  })

  test('仮登録の読み取りの DatabaseError はそのまま投げる', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserTmpService, 'readUserTmp').mockRejectedValue(failure)
    await expect(
      createUser({
        token: 'f'.repeat(64),
        name: taro.name,
        password: taro.password,
        userAgent: undefined,
      }),
    ).rejects.toBe(failure)
  })

  test('書き込みの DatabaseError はそのまま投げる', async () => {
    const token = await requestSignUp(taro.email)
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserService, 'createUser').mockRejectedValue(failure)
    await expect(
      createUser({ token, name: taro.name, password: taro.password, userAgent: undefined }),
    ).rejects.toBe(failure)
  })
})

describe('readMe', () => {
  test('ログイン中のユーザーを返す', async () => {
    const session = await signUp(taro)
    await expect(readMe({ userId: session.user.id })).resolves.toStrictEqual(session.user)
  })

  test('2 段階認証を有効にしたユーザーは totpEnabled が true になる', async () => {
    const session = await signUp(taro)
    await enableTotp(session.user.id)
    await expect(readMe({ userId: session.user.id })).resolves.toStrictEqual({
      ...session.user,
      totpEnabled: true,
    })
  })

  test('退会したユーザーは UnauthorizedError になる', async () => {
    const session = await signUp(taro)
    await deleteMe({ userId: session.user.id })
    await expect(readMe({ userId: session.user.id })).rejects.toStrictEqual(
      new UnauthorizedError('ログインしていません。'),
    )
  })
})

describe('deleteMe', () => {
  test('そのユーザーのすべてのログインを終わらせる', async () => {
    const session = await signUp(taro)
    await expect(deleteMe({ userId: session.user.id })).resolves.toBeUndefined()
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toStrictEqual([])
  })

  test('メールアドレスを空ける（新しいユーザーとしてもう一度登録できる）', async () => {
    const first = await signUp(taro)
    await deleteMe({ userId: first.user.id })
    const second = await signUp(taro)
    expect(second.user.id).not.toBe(first.user.id)
  })
})
