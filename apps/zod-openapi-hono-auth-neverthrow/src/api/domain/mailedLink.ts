import * as z from 'zod'

// メールで送ったリンク（登録を終えるため、またはパスワードを再設定するため）は、トークンを持って
// 戻ってくる。トークンはデータベースの行を指すか、どの行も指さない。リンクの有効期限は行が
// 持っている。リンクが通るかどうかを、行と時刻からここで判断する。答えは選択型。名前の付いた 2 つの
// 場合のうち、ちょうど 1 つである値（`type` がどちらかを表す）で、その場合に存在する値だけを持つ。
//
//   リンクの仮登録のユーザーと時刻   →   accepted / rejected   readEmailVerificationLink
//   リンクのパスワード再設定と時刻   →   accepted / rejected   readPasswordResetLink
//
// 行があっても、通らないことがある（リンクの期限切れ）。答えではそれを表せない。登録する
// アドレスも、パスワードを置き換えるユーザーも、`accepted` だけが持つ。usecase は、次へ進んでよい
// 場合から値を取り出す。`type` を見るまでは、先に進むためのアドレスもユーザーも無い。

const ReadEmailVerificationLinkInput = z
  .object({
    tmp: z
      .object({
        email: z.string().meta({
          description: 'リンクを送った先のアドレス',
          example: 'taro@example.com',
        }),
        expiresAt: z.date().meta({ description: 'リンクの有効期限' }),
      })
      .readonly()
      .optional()
      .meta({
        description:
          'リンクの仮登録のユーザー（データベースにあるもの）。知らないリンク（送っていない、または使用済み）なら undefined',
      }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: '登録のメールのリンクを確かめるための入力' })

/**
 * 登録のメールのリンクを確かめる。送ったリンクで、期限が切れていなければ通る。
 *
 * リンクを開けたことがアドレスの確認になるので、`email` を持つのは `accepted` だけ。期限の切れた
 * リンクのアドレスでユーザーを登録することはできない。答えにアドレスが入っていないため。知らない
 * リンクと期限切れのリンクは、どちらも同じ `rejected`。どちらの場合も、登録を最初からやり直す。
 *
 * @param input.tmp - リンクの仮登録のユーザー（`email`・`expiresAt`）。知らないリンクなら undefined
 * @param input.now - 現在時刻
 * @returns `accepted`（確認済みの `email` を持つ）か `rejected`
 * @example
 * readEmailVerificationLink({
 *   tmp: { email: 'taro@example.com', expiresAt: new Date('2026-12-02T00:00:00.000Z') },
 *   now: new Date('2026-12-01T12:00:00.000Z'),
 * })
 * // => { type: 'accepted', email: 'taro@example.com' }
 * @example
 * // リンクの期限切れ
 * readEmailVerificationLink({
 *   tmp: { email: 'taro@example.com', expiresAt: new Date('2026-12-02T00:00:00.000Z') },
 *   now: new Date('2026-12-02T00:00:00.000Z'),
 * })
 * // => { type: 'rejected' }
 */
export const readEmailVerificationLink = (
  input: z.infer<typeof ReadEmailVerificationLinkInput>,
) => {
  const { tmp, now } = input
  if (tmp === undefined || tmp.expiresAt.getTime() <= now.getTime()) {
    return { type: 'rejected' } as const
  }
  return { type: 'accepted', email: tmp.email } as const
}

const ReadPasswordResetLinkInput = z
  .object({
    reset: z
      .object({
        userId: z.string().meta({
          description: '再設定を頼んだユーザーの ID',
          example: 'tz4a98xxat96iws9zmbrgj3a',
        }),
        expiresAt: z.date().meta({ description: 'リンクの有効期限' }),
      })
      .readonly()
      .optional()
      .meta({
        description:
          'リンクのパスワード再設定（データベースにあるもの）。知らないリンク（送っていない、または使用済み）なら undefined',
      }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: 'パスワード再設定のメールのリンクを確かめるための入力' })

/**
 * パスワード再設定のメールのリンクを確かめる。送ったリンクで、未使用で、期限が切れていなければ
 * 通る。
 *
 * `userId` を持つのは `accepted` だけなので、期限の切れたリンクでパスワードを置き換えられる
 * ユーザーはいない。知らないリンクと期限切れのリンクは、どちらも同じ `rejected`。どちらの場合も、
 * リンクを頼み直す。
 *
 * @param input.reset - リンクのパスワード再設定（`userId`・`expiresAt`）。知らないリンクなら
 * undefined
 * @param input.now - 現在時刻
 * @returns `accepted`（パスワードを置き換えるユーザーの `userId` を持つ）か `rejected`
 * @example
 * readPasswordResetLink({
 *   reset: { userId: 'tz4a98xxat96iws9zmbrgj3a', expiresAt: new Date('2026-12-01T00:30:00.000Z') },
 *   now: new Date('2026-12-01T00:10:00.000Z'),
 * })
 * // => { type: 'accepted', userId: 'tz4a98xxat96iws9zmbrgj3a' }
 * @example
 * // 知らないリンク、または使用済みのリンク
 * readPasswordResetLink({ reset: undefined, now: new Date('2026-12-01T00:10:00.000Z') })
 * // => { type: 'rejected' }
 */
export const readPasswordResetLink = (input: z.infer<typeof ReadPasswordResetLinkInput>) => {
  const { reset, now } = input
  if (reset === undefined || reset.expiresAt.getTime() <= now.getTime()) {
    return { type: 'rejected' } as const
  }
  return { type: 'accepted', userId: reset.userId } as const
}
