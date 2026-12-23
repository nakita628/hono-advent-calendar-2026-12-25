import { describe, expect, test } from 'vite-plus/test'
import * as z from 'zod'

import {
  makeGithubProfile,
  makeGoogleProfile,
  readOauthCallback,
  readOauthLoginDecision,
} from './oauth'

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

// データベースが返すユーザー。ただの文字列で、ブランドは付いていない。
const user = {
  id: 'tz4a98xxat96iws9zmbrgj3a',
  name: 'Octo Cat',
  email: 'octocat@github.com',
  totpEnabled: false,
}
// 同じユーザーが 2 段階認証を有効にした後。
const userWithTotp = { ...user, totpEnabled: true }

describe('readOauthCallback', () => {
  test('accepted: state が Cookie と同じ。認可コードと verifier を持つ', () => {
    expect(readOauthCallback({ code, state, expectedState: state, verifier })).toStrictEqual({
      type: 'accepted',
      code,
      verifier,
    })
  })

  test('rejected: state が Cookie と違う（ログイン CSRF）', () => {
    expect(readOauthCallback({ code, state, expectedState: otherState, verifier })).toStrictEqual({
      type: 'rejected',
    })
  })

  test('rejected: 認可コードが無い（ユーザーが断った、またはプロバイダーが失敗した）', () => {
    expect(
      readOauthCallback({ code: undefined, state, expectedState: state, verifier }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: state が無い', () => {
    expect(
      readOauthCallback({ code, state: undefined, expectedState: state, verifier }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: Cookie が無くなった（期限切れ、または別のブラウザ）', () => {
    expect(readOauthCallback({ code, state, expectedState: undefined, verifier })).toStrictEqual({
      type: 'rejected',
    })
    expect(
      readOauthCallback({ code, state, expectedState: state, verifier: undefined }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: 何も無い（undefined の state は「同じ」とみなさない）', () => {
    expect(
      readOauthCallback({
        code: undefined,
        state: undefined,
        expectedState: undefined,
        verifier: undefined,
      }),
    ).toStrictEqual({ type: 'rejected' })
  })
})

describe('makeGithubProfile', () => {
  test('verified: 確認済みのプライマリのアドレス。一覧のどこにあってもよい', () => {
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
    ).toStrictEqual({ type: 'verified', githubId, name: 'Octo Cat', email: octocatEmail })
  })

  test('verified: 表示名が未設定なら、名前はユーザー名で代用する', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: null,
        emails: [{ email: octocatEmail, primary: true, verified: true }],
      }),
    ).toStrictEqual({ type: 'verified', githubId, name: 'octocat', email: octocatEmail })
  })

  test('unverified: プライマリのアドレスが未確認（確認済みの別のアドレスがあっても）', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: null,
        emails: [
          { email: octocatEmail, primary: true, verified: false },
          { email: otherEmail, primary: false, verified: true },
        ],
      }),
    ).toStrictEqual({ type: 'unverified', githubId })
  })

  test('unverified: GitHub がアドレスを返さなかった', () => {
    expect(
      makeGithubProfile({ githubId, login: 'octocat', name: 'Octo Cat', emails: [] }),
    ).toStrictEqual({ type: 'unverified', githubId })
  })

  test('unverified: 確認済みのプライマリのアドレスが、この API の受け付けない形', () => {
    expect(
      makeGithubProfile({
        githubId,
        login: 'octocat',
        name: null,
        emails: [
          { email: undefined, primary: true, verified: true },
          { email: otherEmail, primary: false, verified: true },
        ],
      }),
    ).toStrictEqual({ type: 'unverified', githubId })
  })
})

describe('makeGoogleProfile', () => {
  test('verified: Google が確認済みのアドレス', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: 'Taro Yamada',
        email: taroEmail,
        emailVerified: true,
      }),
    ).toStrictEqual({ type: 'verified', googleSub, name: 'Taro Yamada', email: taroEmail })
  })

  test('verified: 表示名が未設定なら "Google ユーザー" になる', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: undefined,
        email: taroEmail,
        emailVerified: true,
      }),
    ).toStrictEqual({ type: 'verified', googleSub, name: 'Google ユーザー', email: taroEmail })
  })

  test('unverified: Google がアドレスを確認していない', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: 'Taro Yamada',
        email: taroEmail,
        emailVerified: false,
      }),
    ).toStrictEqual({ type: 'unverified', googleSub })
  })

  test('unverified: アドレスが確認済みかどうかを、Google が返さない', () => {
    expect(
      makeGoogleProfile({
        googleSub,
        name: 'Taro Yamada',
        email: taroEmail,
        emailVerified: undefined,
      }),
    ).toStrictEqual({ type: 'unverified', googleSub })
  })

  test('unverified: 「確認済み」なのにアドレスが無い（2 つの項目が食い違う）', () => {
    expect(
      makeGoogleProfile({ googleSub, name: 'Taro Yamada', email: undefined, emailVerified: true }),
    ).toStrictEqual({ type: 'unverified', googleSub })
  })
})

describe('readOauthLoginDecision', () => {
  test('logIn: アカウントのユーザーがいる', () => {
    expect(
      readOauthLoginDecision({
        profile: { type: 'verified', name: 'Octo Cat', email: octocatEmail },
        registered: user,
      }),
    ).toStrictEqual({ type: 'logIn', user })
  })

  test('logIn: 登録済みのユーザーは、アドレスが確認済みでなくなってもログインできる', () => {
    expect(
      readOauthLoginDecision({ profile: { type: 'unverified' }, registered: user }),
    ).toStrictEqual({ type: 'logIn', user })
  })

  test('logIn: ユーザーは登録済みのもので、プロバイダーがいま返した内容ではない', () => {
    expect(
      readOauthLoginDecision({
        profile: { type: 'verified', name: 'Renamed', email: otherEmail },
        registered: user,
      }),
    ).toStrictEqual({ type: 'logIn', user })
  })

  test('askSecondFactor: アカウントのユーザーが 2 段階認証を有効にしている', () => {
    expect(
      readOauthLoginDecision({
        profile: { type: 'verified', name: 'Octo Cat', email: octocatEmail },
        registered: userWithTotp,
      }),
    ).toStrictEqual({ type: 'askSecondFactor', userId: 'tz4a98xxat96iws9zmbrgj3a' })
  })

  test('askSecondFactor: プロフィールが何であっても、プロバイダーは 1 段階目', () => {
    expect(
      readOauthLoginDecision({ profile: { type: 'unverified' }, registered: userWithTotp }),
    ).toStrictEqual({ type: 'askSecondFactor', userId: 'tz4a98xxat96iws9zmbrgj3a' })
  })

  test('askSecondFactor: 2 段階目の前に渡すのは、ユーザーの ID だけ', () => {
    expect(
      Object.keys(
        readOauthLoginDecision({ profile: { type: 'unverified' }, registered: userWithTotp }),
      ),
    ).toStrictEqual(['type', 'userId'])
  })

  test('register: 確認済みのアドレスでの初回ログイン。名前とアドレスを持つ', () => {
    expect(
      readOauthLoginDecision({
        profile: { type: 'verified', name: 'Octo Cat', email: octocatEmail },
        registered: undefined,
      }),
    ).toStrictEqual({ type: 'register', name: 'Octo Cat', email: octocatEmail })
  })

  test('register: GitHub と Google のプロフィールを、そのまま受け取れる', () => {
    expect(
      readOauthLoginDecision({
        profile: makeGithubProfile({
          githubId,
          login: 'octocat',
          name: null,
          emails: [{ email: octocatEmail, primary: true, verified: true }],
        }),
        registered: undefined,
      }),
    ).toStrictEqual({ type: 'register', name: 'octocat', email: octocatEmail })
    expect(
      readOauthLoginDecision({
        profile: makeGoogleProfile({
          googleSub,
          name: 'Taro Yamada',
          email: taroEmail,
          emailVerified: true,
        }),
        registered: undefined,
      }),
    ).toStrictEqual({ type: 'register', name: 'Taro Yamada', email: taroEmail })
  })

  test('refuse: 確認済みのアドレスが無い初回ログイン', () => {
    expect(
      readOauthLoginDecision({ profile: { type: 'unverified' }, registered: undefined }),
    ).toStrictEqual({ type: 'refuse' })
  })
})
