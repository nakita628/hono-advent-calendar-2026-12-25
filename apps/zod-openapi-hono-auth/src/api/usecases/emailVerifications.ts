import { EMAIL_VERIFICATION_MAX_AGE } from '@/api/constants'
import * as MailDomain from '@/api/domain'
import * as MailService from '@/api/services'
import * as RateLimitService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTmpService from '@/api/services'

type CreateEmailVerificationInput = {
  /** 登録するメールアドレス。前後の空白を除き、小文字にしたもの */
  readonly email: string
  /** サイトの origin。メールのリンクの行き先 */
  readonly origin: string
}

/**
 * 登録を始める。アドレスにリンクをメールで送る。リンクを開けることがアドレスの確認になり、
 * 名前とパスワードはリンク先のページで決める。
 *
 * それまで、アドレスは仮登録のユーザー（`user_tmp`）で、`users` には何も書かない。すでに
 * アカウントがあるアドレスには、そのことを知らせるメール（リンク無し）を送る。頼んだ人には
 * どちらの場合も同じ応答が返り、どちらだったかを知るのはアドレスの持ち主だけ。同じ宛先へ続けて
 * 頼まれたときは、1 分間の回数を超えた分を送らない。
 *
 * @throws DatabaseError、MailError を投げる
 */
export async function createEmailVerification(input: CreateEmailVerificationInput) {
  const allowed = await RateLimitService.countMail({ email: input.email })
  if (!allowed) {
    console.warn('メールを送りませんでした（同じ宛先への回数制限）')
    return
  }
  const registered = await UserService.readUserByEmail({ email: input.email })
  if (registered !== undefined) {
    const notice = MailDomain.makeRegisteredNoticeMail({ origin: input.origin })
    await MailService.sendMail({
      to: input.email,
      subject: notice.subject,
      text: notice.text,
      html: notice.html,
    })
    return
  }
  const now = new Date()
  const tmp = await UserTmpService.createUserTmp({
    email: input.email,
    now,
    expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_MAX_AGE * 1000),
  })
  const mail = MailDomain.makeEmailVerificationMail({
    origin: input.origin,
    token: tmp.token,
    maxAge: EMAIL_VERIFICATION_MAX_AGE,
  })
  await MailService.sendMail({
    to: input.email,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  })
}
