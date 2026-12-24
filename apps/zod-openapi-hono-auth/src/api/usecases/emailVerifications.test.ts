import { readLinkToken, stubRefusingResend, stubResend } from '@test/mails'
import { signUp } from '@test/users'
import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError, MailError } from '@/api/errors'
import { db } from '@/api/infra'
import * as UserService from '@/api/services/users'
import * as UserTmpService from '@/api/services/userTmps'
import { users, userTmp } from '@/db'

import { createEmailVerification } from './emailVerifications'
import { createUser, deleteMe } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const ORIGIN = 'https://app.example.com'
const taro = { name: 'Taro', email: 'taro@example.com', password: 'correct-horse' }

describe('createEmailVerification', () => {
  test('空いているアドレスには、登録のページへのリンクを 1 通送る', async () => {
    const readMails = stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    const mails = readMails()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: taro.email, subject: '登録を完了してください' })
    expect(mails[0]?.text).toContain(`${ORIGIN}/signup#token=${readLinkToken(mails[0])}\n`)
  })

  test('頼んだだけではユーザーは登録されない。仮登録の行が 24 時間残るだけ', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    await expect(db.select().from(users)).resolves.toStrictEqual([])
    await expect(
      db.select({ email: userTmp.email, expiresAt: userTmp.expiresAt }).from(userTmp),
    ).resolves.toStrictEqual([
      { email: taro.email, expiresAt: new Date('2026-12-02T00:00:00.000Z') },
    ])
  })

  test('メールのリンクのトークンで、そのアドレスの登録を終えられる', async () => {
    const readMails = stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    const session = await createUser({
      token: readLinkToken(readMails()[0]) ?? '',
      name: taro.name,
      password: taro.password,
      userAgent: undefined,
    })
    expect(session.user).toMatchObject({ name: taro.name, email: taro.email })
  })

  test('もう一度頼むと、別のリンクをもう 1 通送る', async () => {
    const readMails = stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    const tokens = readMails().map(readLinkToken)
    expect(tokens).toHaveLength(2)
    expect(new Set(tokens).size).toBe(2)
  })

  test('すでにアカウントがあるアドレスには、お知らせだけを送る（リンクのトークンは作らない）', async () => {
    await signUp(taro)
    const readMails = stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    const mails = readMails()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: taro.email, subject: 'すでにアカウントがあります' })
    expect(readLinkToken(mails[0])).toBeUndefined()
    await expect(db.select().from(userTmp)).resolves.toStrictEqual([])
  })

  test('GitHub で登録したユーザーのアドレスにも、お知らせを送る', async () => {
    await UserService.createGithubUser({ name: 'Octo', email: taro.email, githubId: '583231' })
    const readMails = stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    expect(readMails().map((mail) => mail.subject)).toStrictEqual(['すでにアカウントがあります'])
  })

  test('退会したユーザーのアドレスは空いているので、リンクを送る', async () => {
    const session = await signUp(taro)
    await deleteMe({ userId: session.user.id })
    const readMails = stubResend()
    await createEmailVerification({ email: taro.email, origin: ORIGIN })
    expect(readMails().map((mail) => mail.subject)).toStrictEqual(['登録を完了してください'])
  })

  test('同じ宛先への 6 通目からは送らず、行も増やさない。ログに残す', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const readMails = stubResend()
    for (let request = 1; request <= 6; request += 1) {
      await createEmailVerification({ email: taro.email, origin: ORIGIN })
    }
    expect(readMails()).toHaveLength(5)
    await expect(db.select().from(userTmp)).resolves.toHaveLength(5)
    expect(warn).toHaveBeenCalledExactlyOnceWith('メールを送りませんでした（同じ宛先への回数制限）')
  })

  test('Resend がメールを断ると MailError になる', async () => {
    stubRefusingResend()
    await expect(
      createEmailVerification({ email: taro.email, origin: ORIGIN }),
    ).rejects.toBeInstanceOf(MailError)
  })

  test('仮登録を保存できなければ DatabaseError になり、メールは送らない', async () => {
    const failure = new DatabaseError({ cause: new Error('D1 is down') })
    vi.spyOn(UserTmpService, 'createUserTmp').mockRejectedValue(failure)
    const readMails = stubResend()
    await expect(createEmailVerification({ email: taro.email, origin: ORIGIN })).rejects.toBe(
      failure,
    )
    expect(readMails()).toStrictEqual([])
  })
})
