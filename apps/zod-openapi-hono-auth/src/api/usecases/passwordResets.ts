import { PASSWORD_RESET_MAX_AGE } from '@/api/constants'
import * as MailDomain from '@/api/domain'
import { MailError, UnauthorizedError } from '@/api/errors'
import * as MailService from '@/api/services'
import * as PasswordResetService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as UserService from '@/api/services'

type CreatePasswordResetInput = {
  /** アカウントのメールアドレス。前後の空白を除き、小文字にしたもの */
  readonly email: string
  /** サイトの origin。メールのリンクの行き先 */
  readonly origin: string
}

/**
 * パスワードの再設定を頼む。アドレスが、パスワードでログインする有効なユーザーのものなら、
 * リンクをメールで送る。
 *
 * それ以外のアドレスには何も送らない。知らないアドレス、退会したユーザーのアドレス、GitHub や
 * Google でだけログインするユーザーのアドレス（再設定するパスワードが無い）。頼んだ人には、
 * どの場合も同じ応答が返る。
 *
 * @throws DatabaseError、MailError を投げる
 */
export async function createPasswordReset(input: CreatePasswordResetInput) {
  const login = await UserService.readLoginByEmail({ email: input.email })
  if (login === undefined) {
    return
  }
  const now = new Date()
  const reset = await PasswordResetService.createPasswordReset({
    userId: login.id,
    now,
    expiresAt: new Date(now.getTime() + PASSWORD_RESET_MAX_AGE * 1000),
  })
  const mail = MailDomain.makePasswordResetMail({
    origin: input.origin,
    token: reset.token,
    maxAge: PASSWORD_RESET_MAX_AGE,
  })
  await MailService.sendMail({
    to: login.email,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  })
}

type UpdatePasswordInput = {
  /** メールのリンクのトークン */
  readonly token: string
  /** 新しい平文のパスワード。ここでハッシュ化する */
  readonly password: string
  /** サイトの origin。お知らせのメールのリンクの行き先 */
  readonly origin: string
}

/**
 * メールのリンクのトークンで、新しいパスワードを設定する。
 *
 * 最初にリンクを使い切るので、リンクが使えるのは 1 回だけ。その後で失敗したら、リンクを
 * 頼み直すことになる。古いパスワードでのログインはすべて終わり、ここでは誰もログインさせない。
 * リンクを持っている人が示したのはメールを読めることで、2 段階目を通れることではない。
 * 2 段階認証はそのまま残る。アカウントの持ち主には、パスワードが変わったことを知らせるメールを
 * 送る。このメールを送れなくても、パスワードは変わっている。
 *
 * @throws リンクが通らなければ UnauthorizedError を投げる。ほかに DatabaseError
 */
export async function updatePassword(input: UpdatePasswordInput) {
  const now = new Date()
  const reset = await PasswordResetService.deletePasswordReset({ token: input.token, now })
  if (reset === undefined) {
    throw new UnauthorizedError('リンクが無効か、期限が切れています。')
  }
  const user = await UserService.readUserById({ userId: reset.userId })
  if (user === undefined) {
    throw new UnauthorizedError('リンクが無効か、期限が切れています。')
  }
  const hashedPassword = await PasswordService.hashPassword({ password: input.password })
  await UserService.updatePassword({ userId: user.id, hashedPassword })
  const notice = MailDomain.makePasswordChangedMail({ origin: input.origin })
  await sendPasswordChangedMail({
    to: user.email,
    subject: notice.subject,
    text: notice.text,
    html: notice.html,
  })
}

type SendPasswordChangedMailInput = {
  /** アカウントの持ち主のアドレス */
  readonly to: string
  /** 件名 */
  readonly subject: string
  /** 本文（プレーンテキスト） */
  readonly text: string
  /** 本文（HTML） */
  readonly html: string
}

/**
 * パスワードが変わったことを知らせるメールを送る（updatePassword の一部）。パスワードはもう
 * 変わっているので、メールを送れなくても失敗にはしない。ログに残すだけ。
 */
async function sendPasswordChangedMail(input: SendPasswordChangedMailInput) {
  try {
    await MailService.sendMail(input)
  } catch (error) {
    if (!(error instanceof MailError)) throw error
    // oxlint-disable-next-line no-console
    console.warn('パスワード変更のお知らせメールを送れませんでした', error.cause)
  }
}
