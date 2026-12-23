import { describe, expect, test } from 'vite-plus/test'

import { hashPassword, verifyPassword } from './passwords'

describe('hashPassword', () => {
  test('コスト 10 の bcrypt ハッシュを作り、平文のパスワードは返さない', async () => {
    const hashed = await hashPassword({ password: 'correct-horse' })
    expect(hashed).toMatch(/^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/u)
  })

  test('ハッシュごとにソルトを付ける: 同じパスワードでも毎回別のハッシュになる', async () => {
    const first = await hashPassword({ password: 'correct-horse' })
    const second = await hashPassword({ password: 'correct-horse' })
    expect(first).not.toBe(second)
  })
})

describe('verifyPassword', () => {
  test('ハッシュにしたパスワードは一致する', async () => {
    const hashedPassword = await hashPassword({ password: 'correct-horse' })
    await expect(verifyPassword({ password: 'correct-horse', hashedPassword })).resolves.toBe(true)
  })

  test('別のパスワードは一致しない', async () => {
    const hashedPassword = await hashPassword({ password: 'correct-horse' })
    await expect(verifyPassword({ password: 'wrong-horse', hashedPassword })).resolves.toBe(false)
  })
})
