import { Effect } from 'effect'
import * as z from 'zod'

import { loginRateLimiter, mailRateLimiter } from '@/api/infra'

const CountLoginAttemptInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: '入力されたメールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
  })
  .readonly()
  .meta({ description: 'ログインの試行を数えるための入力' })

/**
 * パスワードでのログインの試行を、メールアドレスごとに数える。数えるのは接続元の IP アドレスでは
 * なくアカウントなので、接続元を変えながらの総当たりも止まる。登録されていないアドレスも同じように
 * 数えるので、止まったかどうかから登録の有無は分からない。
 *
 * ```mermaid
 * flowchart LR
 *   I["email"] --> L{"1 分間の回数<br/>（LOGIN_RATE_LIMITER）"}
 *   L -->|"以内"| T["true"]
 *   L -->|"超えた"| F["false"]
 * ```
 *
 * @param input.email - 入力されたメールアドレス（前後の空白を除き、小文字にしたもの）
 * @returns 受け付けてよければ true。1 分間の回数（`cloudflare.config.ts`）を超えたら false
 */
export const countLoginAttempt = Effect.fn('countLoginAttempt')(function* (
  input: z.infer<typeof CountLoginAttemptInput>,
) {
  const { success } = yield* Effect.promise(() => loginRateLimiter.limit({ key: input.email }))
  return success
})

const CountMailInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: '宛先のメールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
  })
  .readonly()
  .meta({ description: 'メールを数えるための入力' })

/**
 * 登録とパスワード再設定のメールを、宛先ごとに数える。他人のアドレスを入力して、メールを何通も
 * 送りつけることを防ぐ。
 *
 * ```mermaid
 * flowchart LR
 *   I["email"] --> L{"1 分間の回数<br/>（MAIL_RATE_LIMITER）"}
 *   L -->|"以内"| T["true"]
 *   L -->|"超えた"| F["false"]
 * ```
 *
 * @param input.email - 宛先のメールアドレス（前後の空白を除き、小文字にしたもの）
 * @returns 送ってよければ true。1 分間の回数（`cloudflare.config.ts`）を超えたら false
 */
export const countMail = Effect.fn('countMail')(function* (input: z.infer<typeof CountMailInput>) {
  const { success } = yield* Effect.promise(() => mailRateLimiter.limit({ key: input.email }))
  return success
})
