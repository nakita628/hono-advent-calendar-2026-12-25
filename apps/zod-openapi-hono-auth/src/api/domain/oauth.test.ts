import { describe, expect, test } from 'vite-plus/test'

import { makeGithubProfile, makeGoogleProfile, readOauthCallback } from './oauth'

describe('readOauthCallback', () => {
  const callback = { code: 'code', state: 'state', expectedState: 'state', verifier: 'verifier' }

  test('state が Cookie と同じコールバックからは、コードと verifier が得られる', () => {
    expect(readOauthCallback(callback)).toStrictEqual({ code: 'code', verifier: 'verifier' })
  })

  test('Cookie と違う state は拒否する', () => {
    expect(readOauthCallback({ ...callback, expectedState: 'other' })).toBeUndefined()
  })

  test.each(['code', 'state', 'expectedState', 'verifier'] as const)(
    '%s の無いコールバックは拒否する',
    (missing) => {
      expect(readOauthCallback({ ...callback, [missing]: undefined })).toBeUndefined()
    },
  )
})

describe('makeGithubProfile', () => {
  const account = {
    githubId: '583231',
    login: 'octocat',
    name: 'Octo Cat',
    emails: [
      { email: 'other@example.com', primary: false, verified: true },
      { email: ' Octocat@GitHub.com ', primary: true, verified: true },
    ],
  }

  test('確認済みのプライマリのアドレスを、前後の空白を除き小文字にして使う', () => {
    expect(makeGithubProfile(account)).toStrictEqual({
      githubId: '583231',
      name: 'Octo Cat',
      email: 'octocat@github.com',
    })
  })

  test('表示名が未設定なら、ユーザー名で代用する', () => {
    expect(makeGithubProfile({ ...account, name: null }).name).toBe('octocat')
  })

  test('確認されていないプライマリのアドレスは、アドレス無しとして扱う', () => {
    const emails = [{ email: 'octocat@github.com', primary: true, verified: false }]
    expect(makeGithubProfile({ ...account, emails }).email).toBeUndefined()
  })

  test('プライマリでない確認済みのアドレスは、アドレス無しとして扱う', () => {
    const emails = [{ email: 'octocat@github.com', primary: false, verified: true }]
    expect(makeGithubProfile({ ...account, emails }).email).toBeUndefined()
  })

  test('アドレスが 1 つも無ければ、アドレス無しとして扱う', () => {
    expect(makeGithubProfile({ ...account, emails: [] }).email).toBeUndefined()
  })

  test.each([
    ['形式', 'not an address'],
    ['長さ（255 文字）', `${'a'.repeat(64)}@${'b'.repeat(186)}.com`],
  ])('この API が受け付けない%sのアドレスは、アドレス無しとして扱う', (_name, email) => {
    const emails = [{ email, primary: true, verified: true }]
    expect(makeGithubProfile({ ...account, emails }).email).toBeUndefined()
  })
})

describe('makeGoogleProfile', () => {
  const account = {
    googleSub: '110169484474386276334',
    name: 'Taro Yamada',
    email: ' Taro@Example.com ',
    emailVerified: true,
  }

  test('確認済みのアドレスを、前後の空白を除き小文字にして使う', () => {
    expect(makeGoogleProfile(account)).toStrictEqual({
      googleSub: '110169484474386276334',
      name: 'Taro Yamada',
      email: 'taro@example.com',
    })
  })

  test('表示名が未設定なら "Google ユーザー" になる', () => {
    expect(makeGoogleProfile({ ...account, name: undefined }).name).toBe('Google ユーザー')
  })

  test.each([false, undefined])(
    'email_verified が %s のアドレスは、アドレス無しとして扱う',
    (emailVerified) => {
      expect(makeGoogleProfile({ ...account, emailVerified }).email).toBeUndefined()
    },
  )

  test('255 文字のアドレスは、確認済みでもアドレス無しとして扱う', () => {
    const email = `${'a'.repeat(64)}@${'b'.repeat(186)}.com`
    expect(makeGoogleProfile({ ...account, email }).email).toBeUndefined()
  })

  test('確認済みでもアドレスの無いアカウントは、アドレス無しとして扱う', () => {
    expect(makeGoogleProfile({ ...account, email: undefined }).email).toBeUndefined()
  })
})
