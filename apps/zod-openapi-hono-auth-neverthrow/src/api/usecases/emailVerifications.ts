import { err, ok, safeTry } from 'neverthrow'
import * as z from 'zod'

import { EMAIL_VERIFICATION_MAX_AGE } from '@/api/constants'
import * as MailDomain from '@/api/domain'
import { tooManyMails } from '@/api/errors'
import * as MailService from '@/api/services'
import * as RateLimitService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTmpService from '@/api/services'

// `yield*` は `Result` の中身を取り出し、エラーならそこで usecase を終えて返す。

const CreateEmailVerificationInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: '登録するメールアドレス。前後の空白を除き、小文字にしたもの',
      example: 'taro@example.com',
    }),
    origin: z.string().meta({
      description: 'サイトの origin。メールのリンクの行き先',
      example: 'http://localhost:8787',
    }),
  })
  .readonly()
  .meta({ description: '登録を始めるための入力' })

/**
 * 登録を始める。アドレスにリンクをメールで送る。リンクを開けることがアドレスの確認になり、名前と
 * パスワードはリンク先のページで決める。
 *
 * それまで、アドレスは仮登録のユーザー（`user_tmp`）で、`users` には何も書かない。すでに
 * アカウントがあるアドレスには、そのことを知らせるメール（リンク無し）を送る。頼んだ人にはどちらの
 * 場合も同じ応答が返り、どちらだったかを知るのはアドレスの持ち主だけ。同じ宛先へ続けて頼まれた
 * ときは、1 分間の回数を超えた分を送らない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createEmailVerification
 *   participant X as RateLimitService
 *   participant S as UserService（D1）
 *   participant T as UserTmpService（D1）
 *   participant D as MailDomain
 *   participant M as MailService（Resend）
 *   U->>X: countMail
 *   opt 同じ宛先へ送りすぎ
 *     X-->>U: false（何も送らない）
 *   end
 *   U->>S: readUserByEmail
 *   alt アドレスにアカウントがある
 *     S-->>U: user
 *     U->>D: makeRegisteredNoticeMail
 *     D-->>U: subject, text, html
 *     U->>M: sendMail
 *   else 未登録
 *     S-->>U: undefined
 *     U->>T: createUserTmp
 *     T-->>U: token（保存するのはハッシュだけ）
 *     U->>D: makeEmailVerificationMail
 *     D-->>U: subject, text, html（リンクにトークンが入る）
 *     U->>M: sendMail
 *   end
 * ```
 *
 * @param input.email - 登録するメールアドレス。前後の空白を除き、小文字にしたもの
 * @param input.origin - サイトの origin。メールのリンクの行き先
 * @returns なし。同じ宛先へ送りすぎなら TooManyMails、ほかの失敗は DatabaseError か MailError
 */
export const createEmailVerification = (input: z.infer<typeof CreateEmailVerificationInput>) =>
  safeTry(async function* () {
    const allowed = await RateLimitService.countMail({ email: input.email })
    if (!allowed) {
      return err(tooManyMails())
    }
    const registered = yield* UserService.readUserByEmail({ email: input.email })
    if (registered !== undefined) {
      const notice = MailDomain.makeRegisteredNoticeMail({ origin: input.origin })
      yield* MailService.sendMail({
        to: input.email,
        subject: notice.subject,
        text: notice.text,
        html: notice.html,
      })
      return ok()
    }
    const now = new Date()
    const tmp = yield* UserTmpService.createUserTmp({
      email: input.email,
      now,
      expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_MAX_AGE * 1000),
    })
    const mail = MailDomain.makeEmailVerificationMail({
      origin: input.origin,
      token: tmp.token,
      maxAge: EMAIL_VERIFICATION_MAX_AGE,
    })
    yield* MailService.sendMail({
      to: input.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    })
    return ok()
  })
