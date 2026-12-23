import { sha256 } from 'hono/utils/crypto'
import { describe, expect, test, vi } from 'vite-plus/test'

import { hashSha256 } from './hashes'

// hono の `sha256` を本物のまま包む。1 つのテストだけ、Web Crypto API が無い環境の答え（null）に
// 差し替える。
vi.mock('hono/utils/crypto', async (importOriginal) => {
  const original = await importOriginal<typeof import('hono/utils/crypto')>()
  return { ...original, sha256: vi.fn(original.sha256) }
})

describe('hashSha256', () => {
  test('SHA-256 ハッシュを 16 進の 64 文字で返す', async () => {
    await expect(hashSha256({ value: 'abc' })).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })

  test('同じ値は同じハッシュに、違う値は違うハッシュになる（保存したハッシュで探せる）', async () => {
    const first = await hashSha256({ value: 'JBSW-Y3DP-EHPK-3PXP' })
    await expect(hashSha256({ value: 'JBSW-Y3DP-EHPK-3PXP' })).resolves.toBe(first)
    await expect(hashSha256({ value: 'JBSW-Y3DP-EHPK-3PXQ' })).resolves.not.toBe(first)
  })

  test('Web Crypto API が無い環境では、ハッシュ無しで進めずに失敗する', async () => {
    vi.mocked(sha256).mockResolvedValueOnce(null)
    await expect(hashSha256({ value: 'abc' })).rejects.toThrow('この環境では SHA-256 を使えません')
  })
})
