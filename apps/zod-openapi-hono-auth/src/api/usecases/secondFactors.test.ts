import { signTestJwt } from '@test/jwt'
import { enableTotp, makeTotpCode, makeWrongTotpCode, signUp } from '@test/users'
import { eq } from 'drizzle-orm'
import { assert, describe, expect, test, vi } from 'vite-plus/test'

import {
  ConflictError,
  DatabaseError,
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
  UniqueConstraintError,
} from '@/api/errors'
import { db } from '@/api/infra'
import * as JwtService from '@/api/services/jwt'
import * as TotpService from '@/api/services/totp'
import * as UserService from '@/api/services/users'
import * as UserTotpService from '@/api/services/userTotps'
import {
  userRefreshTokenFamily,
  userTotp,
  userTotpFailure,
  userTotpRecoveryCode,
  userTotpTmp,
} from '@/db'

import { createSessionSecondFactor, createTotp, deleteTotp, updateTotp } from './secondFactors'
import { createSession, refreshSession } from './sessions'
import { deleteMe } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const SECOND = 1000
const MINUTE = 60 * SECOND
const STEP = 30 * SECOND
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

/** 時計を NOW で止める。`passTime` で進める。 */
function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
}

function passTime(milliseconds: number) {
  vi.setSystemTime(Date.now() + milliseconds)
}

/**
 * 2 段階認証が有効なユーザーを登録する。時計を止め、設定を確かめたコードの次の時間ステップまで
 * 進める。いまのコードはまだ誰も使っていない。
 */
async function registerWithTotp() {
  freezeTime()
  const signup = await signUp(taro)
  const totp = await enableTotp(signup.user.id)
  passTime(STEP)
  return { user: signup.user, ...totp }
}

/** ログインの 1 段階目（パスワード）を通り、2 段階目のトークンを返す。 */
async function passFirstStep() {
  const session = await createSession({
    email: taro.email,
    password: taro.password,
    userAgent: undefined,
  })
  assert(session.type === 'second-factor')
  return session.secondFactorToken
}

/** 投げられたエラーを返す。投げられなければ undefined。 */
async function readError(work: Promise<unknown>) {
  return work.then(
    () => undefined,
    (caught: unknown) => caught,
  )
}

/** データベースにあるログイン（系列）の数。登録のときの 1 つを含む。 */
async function countFamilies() {
  const rows = await db.select({ id: userRefreshTokenFamily.id }).from(userRefreshTokenFamily)
  return rows.length
}

async function countFailures() {
  const rows = await db.select({ id: userTotpFailure.id }).from(userTotpFailure)
  return rows.length
}

describe('createSessionSecondFactor', () => {
  test('認証アプリのコードでログインを終える（トークンはそのユーザーのもの）', async () => {
    const { user, secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    const session = await createSessionSecondFactor({
      secondFactorToken,
      code: makeTotpCode(secret),
      userAgent: 'Mozilla/5.0',
    })
    expect(session.user).toStrictEqual({ ...user, totpEnabled: true })
    const { userId, deviceId } = await JwtService.verifyAccessToken({ token: session.accessToken })
    expect(userId).toBe(user.id)
    await expect(
      db
        .select({ userAgent: userRefreshTokenFamily.userAgent })
        .from(userRefreshTokenFamily)
        .where(eq(userRefreshTokenFamily.id, deviceId)),
    ).resolves.toStrictEqual([{ userAgent: 'Mozilla/5.0' }])
    await expect(refreshSession({ refreshToken: session.refreshToken })).resolves.toMatchObject({
      userId: user.id,
    })
    await expect(countFamilies()).resolves.toBe(2)
  })

  test('リカバリーコードでもログインを終えられる。使えるのは 1 つにつき 1 回だけ', async () => {
    const { user, recoveryCodes } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    const code = recoveryCodes[0] ?? ''
    await expect(
      createSessionSecondFactor({ secondFactorToken, code, userAgent: undefined }),
    ).resolves.toMatchObject({
      user: { id: user.id },
    })
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(9)
    await expect(
      createSessionSecondFactor({ secondFactorToken, code, userAgent: undefined }),
    ).rejects.toStrictEqual(new UnauthorizedError('コードが違います。'))
  })

  test('間違ったコードは UnauthorizedError になり、ログインは増えない', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeWrongTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('コードが違います。'))
    await expect(countFamilies()).resolves.toBe(1)
  })

  test('知らないリカバリーコードも UnauthorizedError になる', async () => {
    await registerWithTotp()
    await expect(
      createSessionSecondFactor({
        secondFactorToken: await passFirstStep(),
        code: 'AAAA-BBBB-CCCC-DDDD',
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('コードが違います。'))
  })

  test('認証アプリのコードが使えるのは 1 回だけ。次の時間ステップのコードは使える', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    const code = makeTotpCode(secret)
    await createSessionSecondFactor({ secondFactorToken, code, userAgent: undefined })
    await expect(
      createSessionSecondFactor({ secondFactorToken, code, userAgent: undefined }),
    ).rejects.toStrictEqual(new UnauthorizedError('コードが違います。'))
    passTime(STEP)
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).resolves.toBeDefined()
  })

  test('設定を確かめたコードでは、続けてログインできない', async () => {
    freezeTime()
    const signup = await signUp(taro)
    const { secret } = await enableTotp(signup.user.id)
    await expect(
      createSessionSecondFactor({
        secondFactorToken: await passFirstStep(),
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('コードが違います。'))
  })

  test('同じコードを持ったリクエストが同時に来ても、ログインできるのは 1 つだけ', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    const code = makeTotpCode(secret)
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        createSessionSecondFactor({ secondFactorToken, code, userAgent: undefined }),
      ),
    )
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    await expect(countFamilies()).resolves.toBe(2)
  })

  test('正しいと判定された後、同じコードが先に使われていたら UnauthorizedError になる', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    vi.spyOn(UserTotpService, 'createTotpUse').mockRejectedValue(
      new UniqueConstraintError({ cause: new Error('UNIQUE constraint failed') }),
    )
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('コードが違います。'))
  })

  test('5 回間違えるとロックし、正しいコードも確かめない。ロックは最初の間違いから 15 分で終わる', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    for (const _attempt of [1, 2, 3, 4, 5]) {
      expect(
        await readError(
          createSessionSecondFactor({
            secondFactorToken,
            code: makeWrongTotpCode(secret),
            userAgent: undefined,
          }),
        ),
      ).toBeInstanceOf(UnauthorizedError)
    }
    passTime(MINUTE)
    const verify = vi.spyOn(TotpService, 'verifyTotpCode')
    const locked = await readError(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    )
    expect(locked).toStrictEqual(new TooManyRequestsError({ retryAfter: 14 * 60 }))
    expect(verify).not.toHaveBeenCalled()

    passTime(14 * MINUTE)
    // 2 段階目のトークンは 10 分で切れているので、1 段階目からやり直す。
    await expect(
      createSessionSecondFactor({
        secondFactorToken: await passFirstStep(),
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).resolves.toBeDefined()
  })

  test('リカバリーコードの間違いも数え、ロック中は正しいリカバリーコードも使えない', async () => {
    const { recoveryCodes } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    for (const _attempt of [1, 2, 3, 4, 5]) {
      await readError(
        createSessionSecondFactor({
          secondFactorToken,
          code: 'AAAA-BBBB-CCCC-DDDD',
          userAgent: undefined,
        }),
      )
    }
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: recoveryCodes[0] ?? '',
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new TooManyRequestsError({ retryAfter: 15 * 60 }))
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(10)
  })

  test('同時に届いた 30 個の間違ったコードのうち、見るのは 5 個だけ', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    const verify = vi.spyOn(TotpService, 'verifyTotpCode')
    const errors = await Promise.all(
      Array.from({ length: 30 }, () =>
        readError(
          createSessionSecondFactor({
            secondFactorToken,
            code: makeWrongTotpCode(secret),
            userAgent: undefined,
          }),
        ),
      ),
    )
    expect(errors.filter((error) => error instanceof UnauthorizedError)).toHaveLength(5)
    expect(errors.filter((error) => error instanceof TooManyRequestsError)).toHaveLength(25)
    expect(verify).toHaveBeenCalledTimes(5)
  })

  test('ロックを読んだ後に枠が埋まったら、コードを見ずに TooManyRequestsError になる', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    vi.spyOn(UserTotpService, 'createTotpFailure').mockResolvedValue(false)
    const verify = vi.spyOn(TotpService, 'verifyTotpCode')
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new TooManyRequestsError({ retryAfter: 15 * 60 }))
    expect(verify).not.toHaveBeenCalled()
  })

  test.each(['totp', 'recovery'])(
    '正しいコード（%s）は、それまでの間違いを数え直しにする',
    async (kind) => {
      const { secret, recoveryCodes } = await registerWithTotp()
      const secondFactorToken = await passFirstStep()
      for (const _attempt of [1, 2, 3, 4]) {
        await readError(
          createSessionSecondFactor({
            secondFactorToken,
            code: makeWrongTotpCode(secret),
            userAgent: undefined,
          }),
        )
      }
      await expect(countFailures()).resolves.toBe(4)
      await createSessionSecondFactor({
        secondFactorToken,
        code: kind === 'totp' ? makeTotpCode(secret) : (recoveryCodes[0] ?? ''),
        userAgent: undefined,
      })
      await expect(countFailures()).resolves.toBe(0)
    },
  )

  test('1 段階目を通っていなければ（Cookie が無い）UnauthorizedError になる', async () => {
    const { secret } = await registerWithTotp()
    await expect(
      createSessionSecondFactor({
        secondFactorToken: undefined,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('ログインし直してください。'))
  })

  test('2 段階目のトークンは 10 分で切れる。切れたらコードは確かめない', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    passTime(10 * MINUTE)
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('ログインし直してください。'))
    await expect(countFailures()).resolves.toBe(0)
  })

  test('アクセストークンは 2 段階目のトークンとして通らない', async () => {
    const { user, secret } = await registerWithTotp()
    await expect(
      createSessionSecondFactor({
        secondFactorToken: await JwtService.signAccessToken({
          userId: user.id,
          deviceId: user.id,
        }),
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('ログインし直してください。'))
  })

  test('audience が違うトークンは、type と署名が正しくても通らない', async () => {
    const { user, secret } = await registerWithTotp()
    const now = Math.floor(Date.now() / 1000)
    const token = await signTestJwt({
      typ: '2fa+jwt',
      claims: {
        iss: 'zod-openapi-hono-auth',
        aud: 'zod-openapi-hono-auth-api',
        sub: user.id,
        iat: now,
        exp: now + 600,
      },
    })
    await expect(
      createSessionSecondFactor({
        secondFactorToken: token,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('ログインし直してください。'))
  })

  test('1 段階目の後に退会していたら UnauthorizedError になる', async () => {
    const { user, secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    await deleteMe({ userId: user.id })
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('ログインし直してください。'))
  })

  test('1 段階目の後に 2 段階認証を無効にしていたら、1 段階目からやり直す', async () => {
    const { user, secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    await UserTotpService.deleteTotp({ userId: user.id })
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new UnauthorizedError('ログインし直してください。'))
  })

  test('トークンに関するものでないエラーはそのまま投げる', async () => {
    const failure = new Error('unexpected')
    vi.spyOn(JwtService, 'verifySecondFactorToken').mockRejectedValue(failure)
    await expect(
      createSessionSecondFactor({ secondFactorToken: 'any', code: '492039', userAgent: undefined }),
    ).rejects.toBe(failure)
  })

  test('コードを使うときの DatabaseError はそのまま投げる', async () => {
    const { secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserTotpService, 'createTotpUse').mockRejectedValue(failure)
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toBe(failure)
  })
})

describe('createTotp', () => {
  test('認証アプリに入れる秘密と、QR コードにする鍵 URI を返す', async () => {
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    expect(setup).toStrictEqual({
      secret: expect.stringMatching(/^[A-Z2-7]{32}$/u),
      uri: expect.stringContaining(`secret=${setup.secret}`),
    })
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/zod-openapi-hono-auth:taro%40example\.com\?/u)
  })

  test('始めただけでは有効にならない: 秘密は暗号化して 10 分だけ取っておく', async () => {
    freezeTime()
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    const rows = await db.select().from(userTotpTmp)
    expect(rows).toStrictEqual([
      {
        userId: signup.user.id,
        encryptedSecret: expect.any(String),
        expiresAt: new Date(NOW.getTime() + 10 * MINUTE),
        createdAt: NOW,
      },
    ])
    expect(rows[0]?.encryptedSecret).not.toContain(setup.secret)
    await expect(UserService.readUserById({ userId: signup.user.id })).resolves.toHaveProperty(
      'totpEnabled',
      false,
    )
  })

  test('もう一度始めると秘密が変わり、先の秘密のコードでは確かめられない', async () => {
    const signup = await signUp(taro)
    const first = await createTotp({ userId: signup.user.id })
    const second = await createTotp({ userId: signup.user.id })
    expect(second.secret).not.toBe(first.secret)
    await expect(
      updateTotp({ userId: signup.user.id, code: makeTotpCode(first.secret) }),
    ).rejects.toBeInstanceOf(ForbiddenError)
    await expect(
      updateTotp({ userId: signup.user.id, code: makeTotpCode(second.secret) }),
    ).resolves.toBeDefined()
  })

  test('すでに有効なら ConflictError になる', async () => {
    const { user } = await registerWithTotp()
    await expect(createTotp({ userId: user.id })).rejects.toStrictEqual(
      new ConflictError('2 段階認証はすでに有効です。'),
    )
  })

  test('退会したユーザーは UnauthorizedError になる', async () => {
    const signup = await signUp(taro)
    await deleteMe({ userId: signup.user.id })
    await expect(createTotp({ userId: signup.user.id })).rejects.toStrictEqual(
      new UnauthorizedError('ログインしていません。'),
    )
  })
})

describe('updateTotp', () => {
  test('認証アプリのコードで 2 段階認証を有効にし、リカバリーコードを 10 個返す', async () => {
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    const issued = await updateTotp({
      userId: signup.user.id,
      code: makeTotpCode(setup.secret),
    })
    expect(new Set(issued.recoveryCodes).size).toBe(10)
    await expect(UserService.readUserById({ userId: signup.user.id })).resolves.toHaveProperty(
      'totpEnabled',
      true,
    )
    await expect(db.select().from(userTotpTmp)).resolves.toStrictEqual([])
  })

  test('間違ったコードは ForbiddenError になり、有効にならない。同じ秘密でもう一度確かめられる', async () => {
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    await expect(
      updateTotp({ userId: signup.user.id, code: makeWrongTotpCode(setup.secret) }),
    ).rejects.toStrictEqual(new ForbiddenError('コードが違います。'))
    await expect(db.select().from(userTotp)).resolves.toStrictEqual([])
    await expect(
      updateTotp({ userId: signup.user.id, code: makeTotpCode(setup.secret) }),
    ).resolves.toBeDefined()
  })

  test('設定を始めていなければ ConflictError になる', async () => {
    const signup = await signUp(taro)
    await expect(updateTotp({ userId: signup.user.id, code: '492039' })).rejects.toStrictEqual(
      new ConflictError('進行中の設定がありません。もう一度始めてください。'),
    )
  })

  test('設定は 10 分で切れ、切れたら ConflictError になる', async () => {
    freezeTime()
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    passTime(10 * MINUTE)
    await expect(
      updateTotp({ userId: signup.user.id, code: makeTotpCode(setup.secret) }),
    ).rejects.toStrictEqual(new ConflictError('進行中の設定がありません。もう一度始めてください。'))
  })

  test('同じコードで同時に確かめても、リカバリーコードを受け取るのは 1 つだけ', async () => {
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    const code = makeTotpCode(setup.secret)
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => updateTotp({ userId: signup.user.id, code })),
    )
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(
      results.filter(
        (result) => result.status === 'rejected' && result.reason instanceof ConflictError,
      ),
    ).toHaveLength(4)
    await expect(db.select().from(userTotpRecoveryCode)).resolves.toHaveLength(10)
  })

  test('設定を読んだ後に、同時に届いた別のリクエストが有効にしていたら ConflictError になる', async () => {
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    vi.spyOn(UserTotpService, 'createTotp').mockRejectedValue(
      new UniqueConstraintError({ cause: new Error('UNIQUE constraint failed') }),
    )
    await expect(
      updateTotp({ userId: signup.user.id, code: makeTotpCode(setup.secret) }),
    ).rejects.toStrictEqual(new ConflictError('2 段階認証はすでに有効です。'))
  })

  test('書き込みの DatabaseError はそのまま投げる', async () => {
    const signup = await signUp(taro)
    const setup = await createTotp({ userId: signup.user.id })
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserTotpService, 'createTotp').mockRejectedValue(failure)
    await expect(
      updateTotp({ userId: signup.user.id, code: makeTotpCode(setup.secret) }),
    ).rejects.toBe(failure)
  })
})

describe('deleteTotp', () => {
  test('認証アプリのコードで 2 段階認証を無効にし、パスワードだけでログインできるようになる', async () => {
    const { user, secret } = await registerWithTotp()
    await expect(
      deleteTotp({ userId: user.id, code: makeTotpCode(secret) }),
    ).resolves.toBeUndefined()
    await expect(
      createSession({ email: taro.email, password: taro.password, userAgent: undefined }),
    ).resolves.toMatchObject({ type: 'session', user: { totpEnabled: false } })
  })

  test('リカバリーコードでも無効にできる', async () => {
    const { user, recoveryCodes } = await registerWithTotp()
    await deleteTotp({ userId: user.id, code: recoveryCodes[9] ?? '' })
    await expect(db.select().from(userTotp)).resolves.toStrictEqual([])
  })

  test('間違ったコードは ForbiddenError になり、有効なまま', async () => {
    const { user, secret } = await registerWithTotp()
    await expect(
      deleteTotp({ userId: user.id, code: makeWrongTotpCode(secret) }),
    ).rejects.toStrictEqual(new ForbiddenError('コードが違います。'))
    await expect(db.select().from(userTotp)).resolves.toHaveLength(1)
  })

  test('知らないリカバリーコードも ForbiddenError になり、有効なまま', async () => {
    const { user } = await registerWithTotp()
    await expect(
      deleteTotp({ userId: user.id, code: 'AAAA-BBBB-CCCC-DDDD' }),
    ).rejects.toStrictEqual(new ForbiddenError('コードが違います。'))
    await expect(db.select().from(userTotp)).resolves.toHaveLength(1)
  })

  test('正しいと判定された後、同じコードが先に使われていたら ForbiddenError になり、有効なまま', async () => {
    const { user, secret } = await registerWithTotp()
    vi.spyOn(UserTotpService, 'createTotpUse').mockRejectedValue(
      new UniqueConstraintError({ cause: new Error('UNIQUE constraint failed') }),
    )
    await expect(deleteTotp({ userId: user.id, code: makeTotpCode(secret) })).rejects.toStrictEqual(
      new ForbiddenError('コードが違います。'),
    )
    await expect(db.select().from(userTotp)).resolves.toHaveLength(1)
  })

  test('ロックを読んだ後に枠が埋まったら、コードを見ずに TooManyRequestsError になる', async () => {
    const { user, secret } = await registerWithTotp()
    vi.spyOn(UserTotpService, 'createTotpFailure').mockResolvedValue(false)
    const verify = vi.spyOn(TotpService, 'verifyTotpCode')
    await expect(deleteTotp({ userId: user.id, code: makeTotpCode(secret) })).rejects.toStrictEqual(
      new TooManyRequestsError({ retryAfter: 15 * 60 }),
    )
    expect(verify).not.toHaveBeenCalled()
    await expect(db.select().from(userTotp)).resolves.toHaveLength(1)
  })

  test('コードを使うときの DatabaseError はそのまま投げる', async () => {
    const { user, secret } = await registerWithTotp()
    const failure = new DatabaseError({ cause: 'D1 is down' })
    vi.spyOn(UserTotpService, 'createTotpUse').mockRejectedValue(failure)
    await expect(deleteTotp({ userId: user.id, code: makeTotpCode(secret) })).rejects.toBe(failure)
  })

  test('間違いは、ログインの 2 段階目と合わせて数える', async () => {
    const { user, secret } = await registerWithTotp()
    const secondFactorToken = await passFirstStep()
    for (const _attempt of [1, 2, 3]) {
      await readError(
        createSessionSecondFactor({
          secondFactorToken,
          code: makeWrongTotpCode(secret),
          userAgent: undefined,
        }),
      )
    }
    for (const _attempt of [4, 5]) {
      await readError(deleteTotp({ userId: user.id, code: makeWrongTotpCode(secret) }))
    }
    await expect(deleteTotp({ userId: user.id, code: makeTotpCode(secret) })).rejects.toStrictEqual(
      new TooManyRequestsError({ retryAfter: 15 * 60 }),
    )
    await expect(
      createSessionSecondFactor({
        secondFactorToken,
        code: makeTotpCode(secret),
        userAgent: undefined,
      }),
    ).rejects.toStrictEqual(new TooManyRequestsError({ retryAfter: 15 * 60 }))
  })

  test('有効でなければ ConflictError になる', async () => {
    const signup = await signUp(taro)
    await expect(deleteTotp({ userId: signup.user.id, code: '492039' })).rejects.toStrictEqual(
      new ConflictError('2 段階認証は有効ではありません。'),
    )
  })
})
