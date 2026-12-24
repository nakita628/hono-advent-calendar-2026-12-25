import { DateTime, Effect, Result } from 'effect'
import * as z from 'zod'

import { PASSWORD_RESET_MAX_AGE } from '@/api/constants'
import * as MailDomain from '@/api/domain'
import { UnauthorizedError } from '@/api/errors'
import * as MailService from '@/api/services'
import * as PasswordResetService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RateLimitService from '@/api/services'
import * as UserService from '@/api/services'

const CreatePasswordResetInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: 'アカウントのメールアドレス。前後の空白を除き、小文字にしたもの',
      example: 'taro@example.com',
    }),
    origin: z.string().meta({
      description: 'サイトの origin。メールのリンクの行き先',
      example: 'http://localhost:8787',
    }),
  })
  .readonly()
  .meta({ description: 'パスワードの再設定を頼むための入力' })

/**
 * パスワードの再設定を頼む。アドレスが、パスワードでログインする有効なユーザーのものなら、リンクを
 * メールで送る。
 *
 * それ以外のアドレスには何も送らない。知らないアドレス、退会したユーザーのアドレス、GitHub や
 * Google でだけログインするユーザーのアドレス（再設定するパスワードが無い）。同じ宛先へ続けて
 * 頼まれたときも、1 分間の回数を超えた分は送らない。頼んだ人には、どの場合も同じ応答が返る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createPasswordReset
 *   participant X as RateLimitService
 *   participant S as UserService（D1）
 *   participant R as PasswordResetService（D1）
 *   participant D as MailDomain
 *   participant M as MailService（Resend）
 *   U->>X: countMail
 *   opt 同じ宛先へ送りすぎ
 *     X-->>U: false（何も送らない）
 *   end
 *   U->>S: readLoginByEmail
 *   alt パスワードを持つ有効なユーザー
 *     S-->>U: user
 *     U->>R: createPasswordReset
 *     R-->>U: token（保存するのはハッシュだけ）
 *     U->>D: makePasswordResetMail
 *     D-->>U: subject, text, html（リンクにトークンが入る）
 *     U->>M: sendMail
 *   else いない
 *     S-->>U: undefined（何も送らない）
 *   end
 * ```
 *
 * @param input.email - アカウントのメールアドレス。前後の空白を除き、小文字にしたもの
 * @param input.origin - サイトの origin。メールのリンクの行き先
 * @returns なし。失敗すると DatabaseError か MailError
 */
export const createPasswordReset = Effect.fn('createPasswordReset')(function* (
  input: z.infer<typeof CreatePasswordResetInput>,
) {
  const allowed = yield* RateLimitService.countMail({ email: input.email })
  if (!allowed) {
    yield* Effect.logWarning('メールを送りませんでした（同じ宛先への回数制限）')
    return undefined
  }
  const login = yield* UserService.readLoginByEmail({ email: input.email })
  if (login === undefined) {
    return undefined
  }
  const now = yield* DateTime.nowAsDate
  const reset = yield* PasswordResetService.createPasswordReset({
    userId: login.id,
    now,
    expiresAt: new Date(now.getTime() + PASSWORD_RESET_MAX_AGE * 1000),
  })
  const mail = MailDomain.makePasswordResetMail({
    origin: input.origin,
    token: reset.token,
    maxAge: PASSWORD_RESET_MAX_AGE,
  })
  yield* MailService.sendMail({
    to: login.email,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  })
  return undefined
})

const UpdatePasswordInput = z
  .object({
    token: z.string().brand<'PasswordResetToken'>().meta({
      description: 'メールのリンクのトークン',
      example: '9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b',
    }),
    password: z.string().brand<'NewPassword'>().meta({
      description: '新しい平文のパスワード。ここでハッシュ化する',
      example: 'correct horse battery staple',
    }),
    origin: z.string().meta({
      description: 'サイトの origin。お知らせのメールのリンクの行き先',
      example: 'http://localhost:8787',
    }),
  })
  .readonly()
  .meta({ description: '再設定のリンクで新しいパスワードを設定するための入力' })

/**
 * メールのリンクのトークンで、新しいパスワードを設定する。
 *
 * 最初にリンクを使い切るので、リンクが使えるのは 1 回だけ。その後で失敗したら、リンクを
 * 頼み直すことになる。古いパスワードでのログインはすべて終わり、ここでは誰もログインさせない。
 * リンクを持っている人が示したのはメールを読めることで、2 段階目を通れることではない。2 段階認証は
 * そのまま残る。アカウントの持ち主には、パスワードが変わったことを知らせるメールを送る。この
 * メールを送れなくても、パスワードは変わっている。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as updatePassword
 *   participant R as PasswordResetService（D1）
 *   participant S as UserService（D1）
 *   participant P as PasswordService
 *   participant D as MailDomain
 *   participant M as MailService（Resend）
 *   U->>R: deletePasswordReset
 *   R-->>U: userId（リンクを知らない、使用済み、期限切れなら undefined: UnauthorizedError）
 *   U->>S: readUserById
 *   S-->>U: user（退会済みなら undefined: UnauthorizedError）
 *   U->>P: hashPassword
 *   P-->>U: hashedPassword
 *   U->>S: updatePassword
 *   S-->>U: 完了（ログインはすべて終わる）
 *   U->>D: makePasswordChangedMail
 *   D-->>U: subject, text, html
 *   U->>M: sendMail
 *   Note over U: MailError は返さず、ログに出す
 * ```
 *
 * @param input.token - メールのリンクのトークン
 * @param input.password - 新しい平文のパスワード。ここでハッシュ化する
 * @param input.origin - サイトの origin。お知らせのメールのリンクの行き先
 * @returns なし。リンクが通らなければ UnauthorizedError、それ以外の失敗は DatabaseError
 */
export const updatePassword = Effect.fn('updatePassword')(function* (
  input: z.infer<typeof UpdatePasswordInput>,
) {
  const now = yield* DateTime.nowAsDate
  const reset = yield* PasswordResetService.deletePasswordReset({ token: input.token, now })
  if (reset === undefined) {
    return yield* new UnauthorizedError({ message: 'リンクが無効か、期限が切れています。' })
  }
  const user = yield* UserService.readUserById({ userId: reset.userId })
  if (user === undefined) {
    return yield* new UnauthorizedError({ message: 'リンクが無効か、期限が切れています。' })
  }
  const hashedPassword = yield* PasswordService.hashPassword({ password: input.password })
  yield* UserService.updatePassword({ userId: user.id, hashedPassword })
  const notice = MailDomain.makePasswordChangedMail({ origin: input.origin })
  const sent = yield* Effect.result(
    MailService.sendMail({
      to: user.email,
      subject: notice.subject,
      text: notice.text,
      html: notice.html,
    }),
  )
  if (Result.isFailure(sent)) {
    yield* Effect.logWarning('パスワード変更のお知らせメールを送れませんでした', sent.failure.cause)
  }
  return undefined
})
