import { readLinkToken, stubRefusingResend, stubResend } from '@test/mails'
import { enableTotp, signUp } from '@test/users'
import { assert, describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, MailError, UnauthorizedError } from '@/api/errors'
import { db } from '@/api/infra'
import * as PasswordResetService from '@/api/services/passwordResets'
import * as PasswordService from '@/api/services/passwords'
import * as UserService from '@/api/services/users'
import { userPasswordReset, userRefreshTokenFamily } from '@/db'

import { createPasswordReset, updatePassword } from './passwordResets'
import { createSession } from './sessions'
import { deleteMe } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const MINUTE = 60 * 1000
const ORIGIN = 'https://app.example.com'
const NEW_PASSWORD = 'battery-staple'
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

/** 時計を NOW で止める。 */
function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
}

/** 再設定を頼み、メールのリンクのトークンを返す。以降のメールも偽の Resend が受け付ける。 */
async function requestReset(email = taro.email) {
  const readMails = stubResend()
  await createPasswordReset({ email, origin: ORIGIN })
  const token = readLinkToken(readMails()[0])
  assert(token !== undefined)
  return { token, readMails }
}

describe('createPasswordReset', () => {
  test('パスワードでログインするユーザーには、再設定のページへのリンクを 1 通送る', async () => {
    await signUp(taro)
    const { token, readMails } = await requestReset()
    const mails = readMails()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: taro.email, subject: 'パスワードの再設定' })
    expect(mails[0]?.text).toContain(`${ORIGIN}/reset-password#token=${token}\n`)
  })

  test('リンクは 30 分で切れる', async () => {
    freezeTime()
    const session = await signUp(taro)
    await requestReset()
    await expect(
      db
        .select({ userId: userPasswordReset.userId, expiresAt: userPasswordReset.expiresAt })
        .from(userPasswordReset),
    ).resolves.toStrictEqual([
      { userId: session.user.id, expiresAt: new Date('2026-12-01T00:30:00.000Z') },
    ])
  })

  test('頼んだだけでは何も変わらない: パスワードもログインもそのまま', async () => {
    await signUp(taro)
    await requestReset()
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toHaveLength(1)
    await expect(
      createSession({ email: taro.email, password: taro.password, userAgent: undefined }),
    ).resolves.toBeDefined()
  })

  test('同じ宛先への 6 通目からは送らず、行も増やさない。ログに残す', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await signUp(taro)
    const readMails = stubResend()
    for (let request = 1; request <= 6; request += 1) {
      await createPasswordReset({ email: taro.email, origin: ORIGIN })
    }
    expect(readMails()).toHaveLength(5)
    await expect(db.select().from(userPasswordReset)).resolves.toHaveLength(5)
    expect(warn).toHaveBeenCalledExactlyOnceWith('メールを送りませんでした（同じ宛先への回数制限）')
  })

  test('知らないアドレスには何も送らず、何も保存しない', async () => {
    const readMails = stubResend()
    await expect(
      createPasswordReset({ email: 'nobody@example.com', origin: ORIGIN }),
    ).resolves.toBeUndefined()
    expect(readMails()).toStrictEqual([])
    await expect(db.select().from(userPasswordReset)).resolves.toStrictEqual([])
  })

  test('GitHub でだけログインするユーザーには何も送らない（再設定するパスワードが無い）', async () => {
    await UserService.createGithubUser({ name: 'Octo', email: taro.email, githubId: '583231' })
    const readMails = stubResend()
    await createPasswordReset({ email: taro.email, origin: ORIGIN })
    expect(readMails()).toStrictEqual([])
  })

  test('退会したユーザーには何も送らない', async () => {
    const session = await signUp(taro)
    await deleteMe({ userId: session.user.id })
    const readMails = stubResend()
    await createPasswordReset({ email: taro.email, origin: ORIGIN })
    expect(readMails()).toStrictEqual([])
  })

  test('Resend がメールを断ると MailError になる', async () => {
    await signUp(taro)
    stubRefusingResend()
    await expect(createPasswordReset({ email: taro.email, origin: ORIGIN })).rejects.toBeInstanceOf(
      MailError,
    )
  })

  test('再設定を保存できなければ DatabaseError になり、メールは送らない', async () => {
    await signUp(taro)
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(PasswordResetService, 'createPasswordReset').mockRejectedValue(failure)
    const readMails = stubResend()
    await expect(createPasswordReset({ email: taro.email, origin: ORIGIN })).rejects.toBe(failure)
    expect(readMails()).toStrictEqual([])
  })
})

describe('updatePassword', () => {
  test('新しいパスワードでログインでき、古いパスワードではログインできない', async () => {
    const signup = await signUp(taro)
    const { token } = await requestReset()
    await expect(
      updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN }),
    ).resolves.toBeUndefined()
    await expect(
      createSession({ email: taro.email, password: NEW_PASSWORD, userAgent: undefined }),
    ).resolves.toMatchObject({ type: 'session', user: { id: signup.user.id } })
    await expect(
      createSession({ email: taro.email, password: taro.password, userAgent: undefined }),
    ).rejects.toStrictEqual(new UnauthorizedError('メールアドレスまたはパスワードが違います。'))
  })

  test('そのユーザーのすべてのログインを終わらせ、新しいログインは作らない', async () => {
    await signUp(taro)
    await createSession({ email: taro.email, password: taro.password, userAgent: undefined })
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toHaveLength(2)
    const { token } = await requestReset()
    await updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN })
    await expect(db.select().from(userRefreshTokenFamily)).resolves.toStrictEqual([])
  })

  test('2 段階認証はそのまま残る: 新しいパスワードでも 2 段階目を求められる', async () => {
    const signup = await signUp(taro)
    await enableTotp(signup.user.id)
    const { token } = await requestReset()
    await updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN })
    await expect(
      createSession({ email: taro.email, password: NEW_PASSWORD, userAgent: undefined }),
    ).resolves.toMatchObject({ type: 'second-factor' })
  })

  test('アカウントの持ち主に、パスワードが変わったことを知らせるメールを送る', async () => {
    await signUp(taro)
    const { token, readMails } = await requestReset()
    await updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN })
    expect(readMails()[1]).toMatchObject({
      to: taro.email,
      subject: 'パスワードが変更されました',
      text: expect.stringContaining(`${ORIGIN}/forgot-password\n`),
    })
  })

  test('お知らせのメールを送れなくても、パスワードは変わっている（警告をログに出す）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await signUp(taro)
    const { token } = await requestReset()
    stubRefusingResend()
    await expect(
      updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN }),
    ).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'パスワード変更のお知らせメールを送れませんでした',
      new MailError({
        cause: { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field.' },
      }),
    )
    await expect(
      createSession({ email: taro.email, password: NEW_PASSWORD, userAgent: undefined }),
    ).resolves.toBeDefined()
  })

  test('知らないトークンは、パスワードをハッシュする前に UnauthorizedError になる', async () => {
    await signUp(taro)
    await requestReset()
    const hashPassword = vi.spyOn(PasswordService, 'hashPassword')
    await expect(
      updatePassword({ token: 'f'.repeat(64), password: NEW_PASSWORD, origin: ORIGIN }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
    expect(hashPassword).not.toHaveBeenCalled()
  })

  test('リンクが使えるのは 1 回だけ', async () => {
    await signUp(taro)
    const { token } = await requestReset()
    await updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN })
    await expect(
      updatePassword({ token, password: 'another-horse', origin: ORIGIN }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
    await expect(
      createSession({ email: taro.email, password: NEW_PASSWORD, userAgent: undefined }),
    ).resolves.toBeDefined()
  })

  test('パスワードが変わると、先に届いていた別のリンクも使えなくなる', async () => {
    await signUp(taro)
    const older = await requestReset()
    const newer = await requestReset()
    await updatePassword({ token: newer.token, password: NEW_PASSWORD, origin: ORIGIN })
    await expect(
      updatePassword({ token: older.token, password: 'another-horse', origin: ORIGIN }),
    ).rejects.toBeInstanceOf(UnauthorizedError)
  })

  test('リンクは 30 分の直前まで使え、30 分ちょうどからは UnauthorizedError になる', async () => {
    freezeTime()
    await signUp(taro)
    const first = await requestReset()
    const second = await requestReset()
    vi.setSystemTime(NOW.getTime() + 30 * MINUTE)
    await expect(
      updatePassword({ token: first.token, password: NEW_PASSWORD, origin: ORIGIN }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
    vi.setSystemTime(NOW.getTime() + 30 * MINUTE - 1)
    await expect(
      updatePassword({ token: second.token, password: NEW_PASSWORD, origin: ORIGIN }),
    ).resolves.toBeUndefined()
  })

  test('退会したユーザーのリンクは使えない', async () => {
    const signup = await signUp(taro)
    const { token } = await requestReset()
    await deleteMe({ userId: signup.user.id })
    await expect(
      updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
  })

  test('リンクを使った直後に退会していたら、パスワードは設定しない', async () => {
    const signup = await signUp(taro)
    const { token } = await requestReset()
    const readUserById = UserService.readUserById
    vi.spyOn(UserService, 'readUserById').mockImplementation(async (input) => {
      await deleteMe({ userId: signup.user.id })
      return readUserById(input)
    })
    const update = vi.spyOn(UserService, 'updatePassword')
    await expect(
      updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN }),
    ).rejects.toStrictEqual(new UnauthorizedError('リンクが無効か、期限が切れています。'))
    expect(update).not.toHaveBeenCalled()
  })

  test('書き込みの DatabaseError はそのまま投げ、お知らせは送らない', async () => {
    await signUp(taro)
    const { token, readMails } = await requestReset()
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserService, 'updatePassword').mockRejectedValue(failure)
    await expect(updatePassword({ token, password: NEW_PASSWORD, origin: ORIGIN })).rejects.toBe(
      failure,
    )
    expect(readMails()).toHaveLength(1)
  })
})
