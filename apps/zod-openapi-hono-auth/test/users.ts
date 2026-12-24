/**
 * usecase のテストで使うユーザーを作る。登録はメールのリンクから、2 段階認証は認証アプリの
 * コードから。どちらも本物の usecase を通す。メールは送らない。リンクのトークンは service で
 * その場で作り、認証アプリの代わりには otpauth を使う。
 */
import { Secret, TOTP } from 'otpauth'

import * as UserTmpService from '@/api/services/userTmps'
import * as SecondFactorUseCase from '@/api/usecases/secondFactors'
import * as UserUseCase from '@/api/usecases/users'

type SignUpInput = {
  /** 表示名 */
  readonly name: string
  /** リンクを送る先のメールアドレス */
  readonly email: string
  /** 平文のパスワード */
  readonly password: string
  /** 登録に使ったブラウザの User-Agent。省略すると、送ってこなかったことにする */
  readonly userAgent?: string
}

/** 登録のリンク（24 時間）のトークンを作る。メールで届くはずのもの。 */
export async function requestSignUp(email: string) {
  const now = new Date()
  const tmp = await UserTmpService.createUserTmp({
    email,
    now,
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
  })
  return tmp.token
}

/** メールのリンクから登録を終える。同時にログインもする。 */
export async function signUp(input: SignUpInput) {
  const token = await requestSignUp(input.email)
  return UserUseCase.createUser({
    token,
    name: input.name,
    password: input.password,
    userAgent: input.userAgent,
  })
}

/**
 * 認証アプリの代わり。秘密から、いまの時刻（から指定した時間ステップだけずらした時刻）の
 * コードを作る。
 */
export function makeTotpCode(secret: string, steps = 0) {
  return new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  }).generate({ timestamp: Date.now() + steps * 30_000 })
}

/** いまのコードとは違う 6 桁（1 桁目を 1 つずらす）。 */
export function makeWrongTotpCode(secret: string) {
  const code = makeTotpCode(secret)
  return `${(Number(code[0]) + 1) % 10}${code.slice(1)}`
}

/**
 * 2 段階認証を有効にする。設定を始め、認証アプリのコードで確かめる。確かめたコードの時間
 * ステップは使用済みになるので、続けてログインするテストは時計を 30 秒進めること。
 *
 * @returns `secret`（認証アプリが持つ秘密）と `recoveryCodes`
 */
export async function enableTotp(userId: string) {
  const setup = await SecondFactorUseCase.createTotp({ userId })
  const issued = await SecondFactorUseCase.updateTotp({
    userId,
    code: makeTotpCode(setup.secret),
  })
  return { secret: setup.secret, recoveryCodes: issued.recoveryCodes }
}
