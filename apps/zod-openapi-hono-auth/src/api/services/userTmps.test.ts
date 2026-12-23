import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { users, userTmp } from '@/db'

import { hashSha256 } from './hashes'
import { createUserTmp, readUserTmp } from './userTmps'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const IN_24_HOURS = new Date('2026-12-02T00:00:00.000Z')

/** 指定した種類のクエリをすべて失敗させる。データベースに繋がらない状態を再現する。 */
function breakDatabase(method: 'select' | 'batch') {
  vi.spyOn(db, method).mockImplementation(() => {
    throw new Error('D1 is down')
  })
}

describe('createUserTmp', () => {
  test('メールのリンクに入れるトークン（256 ビットの乱数の 16 進）を返す', async () => {
    const tmp = await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    expect(tmp).toStrictEqual({ token: expect.stringMatching(/^[0-9a-f]{64}$/u) })
  })

  test('保存するのはトークンの SHA-256 ハッシュだけ。トークンそのものは保存しない', async () => {
    const tmp = await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    await expect(db.select().from(userTmp)).resolves.toStrictEqual([
      {
        id: expect.any(String),
        email: 'taro@example.com',
        tokenHash: await hashSha256({ value: tmp.token }),
        expiresAt: IN_24_HOURS,
        createdAt: NOW,
      },
    ])
  })

  test('users には何も書かない', async () => {
    await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    await expect(db.select().from(users)).resolves.toStrictEqual([])
  })

  test('同じアドレスでもう一度頼むと行が増え、先のリンクも使えるまま', async () => {
    const first = await createUserTmp({
      email: 'taro@example.com',
      now: NOW,
      expiresAt: IN_24_HOURS,
    })
    const second = await createUserTmp({
      email: 'taro@example.com',
      now: NOW,
      expiresAt: IN_24_HOURS,
    })
    expect(second.token).not.toBe(first.token)
    await expect(readUserTmp({ token: first.token, now: NOW })).resolves.toStrictEqual({
      email: 'taro@example.com',
    })
    await expect(readUserTmp({ token: second.token, now: NOW })).resolves.toStrictEqual({
      email: 'taro@example.com',
    })
  })

  test('そのアドレスの期限切れの行を削除し、ほかのアドレスの行は残す', async () => {
    const yesterday = new Date('2026-11-30T00:00:00.000Z')
    await createUserTmp({ email: 'taro@example.com', now: yesterday, expiresAt: NOW })
    await createUserTmp({ email: 'hanako@example.com', now: yesterday, expiresAt: NOW })
    await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    await expect(
      db.select({ email: userTmp.email, expiresAt: userTmp.expiresAt }).from(userTmp),
    ).resolves.toStrictEqual([
      { email: 'hanako@example.com', expiresAt: NOW },
      { email: 'taro@example.com', expiresAt: IN_24_HOURS },
    ])
  })

  test('失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('batch')
    const error = await createUserTmp({
      email: 'taro@example.com',
      now: NOW,
      expiresAt: IN_24_HOURS,
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })
})

describe('readUserTmp', () => {
  test('知らないトークンは undefined', async () => {
    await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    await expect(readUserTmp({ token: 'f'.repeat(64), now: NOW })).resolves.toBeUndefined()
  })

  test('トークンのハッシュを渡しても見つからない（テーブルを見られても登録を終えられない）', async () => {
    const tmp = await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    const tokenHash = await hashSha256({ value: tmp.token })
    await expect(readUserTmp({ token: tokenHash, now: NOW })).resolves.toBeUndefined()
  })

  test('リンクは期限の直前まで使え、期限ちょうどからは見つからない', async () => {
    const tmp = await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    await expect(
      readUserTmp({ token: tmp.token, now: new Date(IN_24_HOURS.getTime() - 1) }),
    ).resolves.toStrictEqual({ email: 'taro@example.com' })
    await expect(readUserTmp({ token: tmp.token, now: IN_24_HOURS })).resolves.toBeUndefined()
  })

  test('読んでも行は消えない（登録を終えるまで、リンクは何度でも開ける）', async () => {
    const tmp = await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    await readUserTmp({ token: tmp.token, now: NOW })
    await expect(readUserTmp({ token: tmp.token, now: NOW })).resolves.toStrictEqual({
      email: 'taro@example.com',
    })
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readUserTmp({ token: 'f'.repeat(64), now: NOW })).rejects.toBeInstanceOf(
      DatabaseError,
    )
  })
})
