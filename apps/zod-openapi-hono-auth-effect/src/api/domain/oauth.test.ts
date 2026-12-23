import { describe, expect, test } from 'vite-plus/test'
import * as z from 'zod'

import { makeGithubProfile, makeGoogleProfile, readOauthCallback } from './oauth'

const code = z.string().brand<'AuthorizationCode'>().parse('a1b2c3d4e5')
const state = z
  .string()
  .brand<'OauthState'>()
  .parse('6a1f3c0e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a')
const otherState = z
  .string()
  .brand<'OauthState'>()
  .parse('0f8d6b4e2c9a7f5d3b1e0c8a6f4d2b9e7c5a3f1d0b8e6c4a2f9d7b5e3c1a0f8d')
const verifier = z
  .string()
  .brand<'PkceVerifier'>()
  .parse('2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a')
const githubId = z.string().brand<'GithubId'>().parse('583231')
const googleSub = z.string().brand<'GoogleSub'>().parse('110169484474386276334')
// アドレスは、正規化とブランド付けが済んだ形で届く。service が、プロバイダーの応答を読むところで
// 行う。
const octocatEmail = z.string().brand<'Email'>().parse('octocat@github.com')
const otherEmail = z.string().brand<'Email'>().parse('other@example.com')
const taroEmail = z.string().brand<'Email'>().parse('taro@example.com')

describe('readOauthCallback', () => {
  test('state が Cookie と同じなら、認可コードと verifier を返す', () => {
    expect(readOauthCallback({ code, state, expectedState: state, verifier })).toStrictEqual({
      code,
      verifier,
    })
  })

  test('state が Cookie と違うコールバックは拒否する（ログイン CSRF）', () => {
    expect(readOauthCallback({ code, state, expectedState: otherState, verifier })).toBeUndefined()
  })

  test('認可コードの無いコールバックは拒否する（ユーザーが断った、またはプロバイダーが失敗した）', () => {
    expect(
      readOauthCallback({ code: undefined, state, expectedState: state, verifier }),
    ).toBeUndefined()
  })

  test('state の無いコールバックは拒否する', () => {
    expect(
      readOauthCallback({ code, state: undefined, expectedState: state, verifier }),
    ).toBeUndefined()
  })

  test('Cookie が無くなったコールバックは拒否する（期限切れ、または別のブラウザ）', () => {
    expect(readOauthCallback({ code, state, expectedState: undefined, verifier })).toBeUndefined()
    expect(
      readOauthCallback({ code, state, expectedState: state, verifier: undefined }),
    ).toBeUndefined()
  })

  test('何も無いコールバックは拒否する（undefined の state は「同じ」とみなさない）', () => {
    expect(
      readOauthCallback({
        code: undefined,
        state: undefined,
        expectedState: undefined,
        verifier: undefined,
      }),
    ).toBeUndefined()
  })
})

describe('makeGithubProfile', () => {
  test('確認済みのプライマリのアドレスを、一覧のどこにあっても使う', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: 'Octo Cat',
        emails: [
          { email: otherEmail, primary: false, verified: true },
          { email: octocatEmail, primary: true, verified: true },
        ],
      }),
    ).toStrictEqual({ githubId, name: 'Octo Cat', email: octocatEmail })
  })

  test('表示名が未設定なら、ユーザー名で代用する', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: null,
        emails: [{ email: octocatEmail, primary: true, verified: true }],
      }).name,
    ).toBe('octocat')
  })

  test('プライマリのアドレスが未確認なら、確認済みの別のアドレスがあってもアドレス無しにする', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: null,
        emails: [
          { email: octocatEmail, primary: true, verified: false },
          { email: otherEmail, primary: false, verified: true },
        ],
      }).email,
    ).toBeUndefined()
  })

  test('GitHub がアドレスを返さなければ、アドレス無しにする', () => {
    expect(
      makeGithubProfile({ githubId, login: 'octocat', name: null, emails: [] }).email,
    ).toBeUndefined()
  })

  test('確認済みのプライマリのアドレスがこの API の受け付けない形なら、アドレス無しにする', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: null,
        emails: [
          { email: undefined, primary: true, verified: true },
          { email: otherEmail, primary: false, verified: true },
        ],
      }).email,
    ).toBeUndefined()
  })
})

describe('makeGoogleProfile', () => {
  test('Google が確認済みのアドレスを使う', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: 'Taro Yamada',
        email: taroEmail,
        emailVerified: true,
      }),
    ).toStrictEqual({ googleSub, name: 'Taro Yamada', email: taroEmail })
  })

  test('Google が確認していなければ、アドレス無しにする', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: 'Taro Yamada',
        email: taroEmail,
        emailVerified: false,
      }).email,
    ).toBeUndefined()
  })

  test('確認済みかどうかを Google が返さなければ、アドレス無しにする', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: 'Taro Yamada',
        email: taroEmail,
        emailVerified: undefined,
      }).email,
    ).toBeUndefined()
  })

  test('確認済みのアカウントにアドレスが無ければ、アドレス無しにする', () => {
    expect(
      makeGoogleProfile({ googleSub, name: 'Taro Yamada', email: undefined, emailVerified: true })
        .email,
    ).toBeUndefined()
  })

  test('表示名が未設定なら "Google ユーザー" になる', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: undefined,
        email: taroEmail,
        emailVerified: true,
      }),
    ).toStrictEqual({ googleSub, name: 'Google ユーザー', email: taroEmail })
  })
})
