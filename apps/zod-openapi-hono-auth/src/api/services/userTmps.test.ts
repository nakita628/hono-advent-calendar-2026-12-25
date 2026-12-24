import { sha256 } from 'hono/utils/crypto'
import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { users, userTmp } from '@/db'

import { createUserTmp, readUserTmp } from './userTmps'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const IN_24_HOURS = new Date('2026-12-02T00:00:00.000Z')

/** 指定した種類のクエリをすべて失敗させる。データベースに繋がらない状態を再現する。 */
function breakDatabase(method: 'select' | 'insert') {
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
        tokenHash: await sha256(tmp.token),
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

  test('Web Crypto API が無い環境では、ハッシュ無しで保存せずに失敗する', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes })
    await expect(
      createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS }),
    ).rejects.toThrow('expected string, received null')
    vi.unstubAllGlobals()
    await expect(db.select().from(userTmp)).resolves.toStrictEqual([])
  })

  test('失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('insert')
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
    await createUserTmp({ email: 'taro@example.com', now: NOW, expiresAt: IN_24_HOURS })
    const rows = await db.select({ token: userTmp.tokenHash, now: userTmp.createdAt }).from(userTmp)
    expect(rows).toHaveLength(1)
    await expect(Promise.all(rows.map(readUserTmp))).resolves.toStrictEqual([undefined])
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

  test('Web Crypto API が無い環境では、ハッシュ無しで探さずに失敗する', async () => {
    vi.stubGlobal('crypto', {})
    await expect(readUserTmp({ token: 'f'.repeat(64), now: NOW })).rejects.toThrow(
      'expected string, received null',
    )
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('select')
    await expect(readUserTmp({ token: 'f'.repeat(64), now: NOW })).rejects.toBeInstanceOf(
      DatabaseError,
    )
  })
})
