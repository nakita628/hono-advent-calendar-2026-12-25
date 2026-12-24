import { sha256 } from 'hono/utils/crypto'
import { describe, expect, test, vi } from 'vite-plus/test'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { userPasswordReset } from '@/db'

import { createPasswordReset, deletePasswordReset } from './passwordResets'
import { createUser } from './users'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const IN_30_MINUTES = new Date('2026-12-01T00:30:00.000Z')

/** 指定した種類のクエリをすべて失敗させる。データベースに繋がらない状態を再現する。 */
function breakDatabase(method: 'insert' | 'delete') {
  vi.spyOn(db, method).mockImplementation(() => {
    throw new Error('D1 is down')
  })
}

/** パスワードログインのユーザーを登録し、その ID を返す。 */
async function register(email = 'taro@example.com') {
  const user = await createUser({ name: 'Taro', email, hashedPassword: '$2b$10$hash' })
  return user.id
}

describe('createPasswordReset', () => {
  test('メールのリンクに入れるトークン（256 ビットの乱数の 16 進）を返す', async () => {
    const userId = await register()
    const reset = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    expect(reset).toStrictEqual({ token: expect.stringMatching(/^[0-9a-f]{64}$/u) })
  })

  test('保存するのはトークンの SHA-256 ハッシュだけ。トークンそのものは保存しない', async () => {
    const userId = await register()
    const reset = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    await expect(db.select().from(userPasswordReset)).resolves.toStrictEqual([
      {
        id: expect.any(String),
        userId,
        tokenHash: await sha256(reset.token),
        expiresAt: IN_30_MINUTES,
        createdAt: NOW,
      },
    ])
  })

  test('もう一度頼むと行が増え、先のリンクも使えるまま', async () => {
    const userId = await register()
    const first = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    const second = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    expect(second.token).not.toBe(first.token)
    await expect(db.select().from(userPasswordReset)).resolves.toHaveLength(2)
    await expect(deletePasswordReset({ token: first.token, now: NOW })).resolves.toStrictEqual({
      userId,
    })
  })

  test('Web Crypto API が無い環境では、ハッシュ無しで保存せずに失敗する', async () => {
    const userId = await register()
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes })
    await expect(
      createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES }),
    ).rejects.toThrow('expected string, received null')
    vi.unstubAllGlobals()
    await expect(db.select().from(userPasswordReset)).resolves.toStrictEqual([])
  })

  test('失敗は、原因を持った DatabaseError になる', async () => {
    breakDatabase('insert')
    const error = await createPasswordReset({
      userId: 'unknown',
      now: NOW,
      expiresAt: IN_30_MINUTES,
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseError)
    expect(error).toHaveProperty('cause', new Error('D1 is down'))
  })
})

describe('deletePasswordReset', () => {
  test('リンクを使うと、誰の再設定だったかが返り、行は消える', async () => {
    const userId = await register()
    const reset = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    await expect(deletePasswordReset({ token: reset.token, now: NOW })).resolves.toStrictEqual({
      userId,
    })
    await expect(db.select().from(userPasswordReset)).resolves.toStrictEqual([])
  })

  test('リンクが使えるのは 1 回だけ: 2 回目は undefined', async () => {
    const userId = await register()
    const reset = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    await deletePasswordReset({ token: reset.token, now: NOW })
    await expect(deletePasswordReset({ token: reset.token, now: NOW })).resolves.toBeUndefined()
  })

  test('同じリンクを持ったリクエストが同時に来ても、行を得るのは 1 つだけ', async () => {
    const userId = await register()
    const reset = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    const results = await Promise.all(
      Array.from({ length: 8 }, () => deletePasswordReset({ token: reset.token, now: NOW })),
    )
    expect(results.filter((result) => result !== undefined)).toStrictEqual([{ userId }])
  })

  test('知らないトークンは undefined で、ほかのリンクには触らない', async () => {
    const userId = await register()
    await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    await expect(deletePasswordReset({ token: 'f'.repeat(64), now: NOW })).resolves.toBeUndefined()
    await expect(db.select().from(userPasswordReset)).resolves.toHaveLength(1)
  })

  test('トークンのハッシュを渡しても使えない（テーブルを見られても再設定できない）', async () => {
    const userId = await register()
    await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    const rows = await db
      .select({ token: userPasswordReset.tokenHash, now: userPasswordReset.createdAt })
      .from(userPasswordReset)
    expect(rows).toHaveLength(1)
    await expect(Promise.all(rows.map(deletePasswordReset))).resolves.toStrictEqual([undefined])
  })

  test('リンクは期限の直前まで使え、期限ちょうどからは使えない', async () => {
    const userId = await register()
    const first = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    const second = await createPasswordReset({ userId, now: NOW, expiresAt: IN_30_MINUTES })
    await expect(
      deletePasswordReset({ token: first.token, now: IN_30_MINUTES }),
    ).resolves.toBeUndefined()
    await expect(
      deletePasswordReset({ token: second.token, now: new Date(IN_30_MINUTES.getTime() - 1) }),
    ).resolves.toStrictEqual({ userId })
  })

  test('Web Crypto API が無い環境では、ハッシュ無しで探さずに失敗する', async () => {
    vi.stubGlobal('crypto', {})
    await expect(deletePasswordReset({ token: 'f'.repeat(64), now: NOW })).rejects.toThrow(
      'expected string, received null',
    )
  })

  test('失敗は DatabaseError になる', async () => {
    breakDatabase('delete')
    await expect(deletePasswordReset({ token: 'f'.repeat(64), now: NOW })).rejects.toBeInstanceOf(
      DatabaseError,
    )
  })
})
