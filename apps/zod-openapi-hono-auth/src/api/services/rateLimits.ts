import { loginRateLimiter, mailRateLimiter } from '@/api/infra'

type CountLoginAttemptInput = {
  /** 入力されたメールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
}

/**
 * パスワードでのログインの試行を、メールアドレスごとに数える。数えるのは接続元の IP アドレスでは
 * なくアカウントなので、接続元を変えながらの総当たりも止まる。登録されていないアドレスも同じように
 * 数えるので、止まったかどうかから登録の有無は分からない。
 *
 * @returns 受け付けてよければ true。1 分間の回数（`cloudflare.config.ts`）を超えたら false
 */
export async function countLoginAttempt(input: CountLoginAttemptInput) {
  const { success } = await loginRateLimiter.limit({ key: input.email })
  return success
}

type CountMailInput = {
  /** 宛先のメールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
}

/**
 * 登録とパスワード再設定のメールを、宛先ごとに数える。他人のアドレスを入力して、メールを何通も
 * 送りつけることを防ぐ。
 *
 * @returns 送ってよければ true。1 分間の回数（`cloudflare.config.ts`）を超えたら false
 */
export async function countMail(input: CountMailInput) {
  const { success } = await mailRateLimiter.limit({ key: input.email })
  return success
}
