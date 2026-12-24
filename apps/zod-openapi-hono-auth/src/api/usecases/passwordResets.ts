import { PASSWORD_RESET_MAX_AGE } from '@/api/constants'
import * as MailDomain from '@/api/domain'
import { UnauthorizedError } from '@/api/errors'
import * as MailService from '@/api/services'
import * as PasswordResetService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RateLimitService from '@/api/services'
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
 * Google でだけログインするユーザーのアドレス（再設定するパスワードが無い）。同じ宛先へ続けて
 * 頼まれたときも、1 分間の回数を超えた分は送らない。頼んだ人には、どの場合も同じ応答が返る。
 *
 * @throws DatabaseError、MailError を投げる
 */
export async function createPasswordReset(input: CreatePasswordResetInput) {
  const allowed = await RateLimitService.countMail({ email: input.email })
  if (!allowed) {
    console.warn('メールを送りませんでした（同じ宛先への回数制限）')
    return
  }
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
  try {
    await MailService.sendMail({
      to: user.email,
      subject: notice.subject,
      text: notice.text,
      html: notice.html,
    })
  } catch (error) {
    // パスワードはもう変わっているので、お知らせを送れなくても失敗にはしない。ログに残すだけ。
    console.warn('パスワード変更のお知らせメールを送れませんでした', error)
  }
}
