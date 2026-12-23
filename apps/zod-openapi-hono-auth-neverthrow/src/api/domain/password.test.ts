import { describe, expect, test } from 'vite-plus/test'

import { readPasswordLoginDecision } from './password'

// データベースが返すユーザー。ただの文字列で、ブランドは付いていない。
const login = {
  id: 'tz4a98xxat96iws9zmbrgj3a',
  name: 'Taro Yamada',
  email: 'taro@example.com',
  totpEnabled: false,
}
// 同じユーザーが 2 段階認証を有効にした後。
const loginWithTotp = { ...login, totpEnabled: true }

describe('readPasswordLoginDecision', () => {
  test('logIn: ユーザーが見つかり、パスワードが一致する', () => {
    expect(readPasswordLoginDecision({ login, matches: true })).toStrictEqual({
      type: 'logIn',
      user: {
        id: 'tz4a98xxat96iws9zmbrgj3a',
        name: 'Taro Yamada',
        email: 'taro@example.com',
        totpEnabled: false,
      },
    })
  })

  test('logIn: ユーザーが持つのは id・name・email・totpEnabled だけ（ハッシュは含まない）', () => {
    // service が読む行にはパスワードのハッシュも入っている。そのまま渡す。
    const row = {
      ...login,
      hashedPassword: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
    }
    expect(readPasswordLoginDecision({ login: row, matches: true })).toStrictEqual({
      type: 'logIn',
      user: login,
    })
  })

  test('askSecondFactor: パスワードが一致し、2 段階認証が有効', () => {
    expect(readPasswordLoginDecision({ login: loginWithTotp, matches: true })).toStrictEqual({
      type: 'askSecondFactor',
      userId: 'tz4a98xxat96iws9zmbrgj3a',
    })
  })

  test('askSecondFactor: 2 段階目の前に渡すのは、ユーザーの ID だけ', () => {
    const row = {
      ...loginWithTotp,
      hashedPassword: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
    }
    expect(Object.keys(readPasswordLoginDecision({ login: row, matches: true }))).toStrictEqual([
      'type',
      'userId',
    ])
  })

  test('refuse: ユーザーは見つかったが、パスワードが一致しない', () => {
    expect(readPasswordLoginDecision({ login, matches: false })).toStrictEqual({ type: 'refuse' })
  })

  test('refuse: 間違ったパスワードは、2 段階認証を見る前に拒否する', () => {
    expect(readPasswordLoginDecision({ login: loginWithTotp, matches: false })).toStrictEqual(
      readPasswordLoginDecision({ login, matches: false }),
    )
  })

  test('refuse: ユーザーがいない（未登録のアドレス、退会したユーザー、パスワード無し）', () => {
    expect(readPasswordLoginDecision({ login: undefined, matches: false })).toStrictEqual({
      type: 'refuse',
    })
  })

  test('refuse: 未登録のアドレスと間違ったパスワードは、同じ答えになる', () => {
    expect(readPasswordLoginDecision({ login: undefined, matches: false })).toStrictEqual(
      readPasswordLoginDecision({ login, matches: false }),
    )
  })

  test('refuse: ユーザーがいなければ、照合の結果が「一致」でも誰もログインしない', () => {
    expect(readPasswordLoginDecision({ login: undefined, matches: true })).toStrictEqual({
      type: 'refuse',
    })
  })
})
