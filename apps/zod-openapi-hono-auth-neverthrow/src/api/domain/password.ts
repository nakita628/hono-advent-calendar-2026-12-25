import * as z from 'zod'

import { readFirstStepDecision } from './totp'

// パスワードでのログインは 3 つの事実から判断する。そのアドレスにパスワードでログインできるのは誰か
// （データベースの行。無いこともある）、パスワードが保存したものと一致するか（boolean）、その
// ユーザーが 2 段階認証を有効にしているか。事実だけなら、起こらない組み合わせ（ユーザーが
// いないのに、パスワードは一致する）も書ける。判断では書けない。`logIn`（ユーザーを持つ）、
// `askSecondFactor`（ユーザーの ID を持つ）、`refuse` のどれかになる。
//
//   ユーザーと照合の結果   →   logIn / askSecondFactor / refuse   readPasswordLoginDecision
//
// `user` を持つのは `logIn` だけ。ログインのトークンは判断が持つユーザーに対して発行するが、
// `type` が `logIn` だと分かるまで、そのユーザーはいない。2 段階認証が有効なユーザーは、
// パスワードだけではここに来ない。判断は `askSecondFactor` になり、ログインさせる `user` を
// 持たない。

const ReadPasswordLoginDecisionInput = z
  .object({
    login: z
      .object({
        id: z.string().meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
        name: z.string().meta({ description: '表示名', example: 'Taro Yamada' }),
        email: z.string().meta({ description: 'メールアドレス', example: 'taro@example.com' }),
        totpEnabled: z.boolean().meta({ description: '2 段階認証が有効かどうか', example: false }),
      })
      .readonly()
      .optional()
      .meta({
        description:
          'そのアドレスにパスワードでログインできるユーザー。いなければ undefined（未登録のアドレス、退会したユーザー、パスワードの無いユーザー）',
      }),
    matches: z.boolean().meta({
      description: 'パスワードが保存したものと一致するかどうか。比べるものが無かったときは false',
      example: true,
    }),
  })
  .readonly()
  .meta({ description: 'パスワードでのログインをどう扱うかを判断するための入力' })

/**
 * パスワードでのログインをどう扱うかを判断する。ログインさせる、2 段階目を求める、拒否するの
 * どれか。
 *
 * | ユーザー   | パスワード | 2 段階認証           | 判断              |
 * | ---------- | ---------- | -------------------- | ----------------- |
 * | 見つかった | 一致する   | 無効                 | `logIn`           |
 * | 見つかった | 一致する   | 有効                 | `askSecondFactor` |
 * | 見つかった | 一致しない | どちらでも           | `refuse`          |
 * | いない     | どちらでも | （ユーザーがいない） | `refuse`          |
 *
 * 未登録のアドレスと間違ったパスワードは、どちらも同じ `refuse`。アドレスが
 * 登録されているかどうかは、答えからは分からない。ユーザーがいなければ、照合の結果が何であっても
 * ログインさせる相手がいない。間違ったパスワードは 2 段階認証を見る前に拒否するので、ユーザーが
 * 有効にしているかどうかも答えからは分からない。
 *
 * パスワードが一致したユーザーは 1 段階目を通っている。その先は、どのログインにも共通の判断
 * （`readFirstStepDecision`）。`logIn` は `user` を持ち（行にあったパスワードのハッシュは
 * 含まない）、`askSecondFactor` は `userId` だけを持つ。
 *
 * @param input.login - そのアドレスにパスワードでログインできるユーザー。いなければ undefined
 * @param input.matches - パスワードが保存したものと一致するかどうか
 * @returns `logIn`（`user`（`id` / `name` / `email` / `totpEnabled: false`）を持つ）、
 * `askSecondFactor`（`userId` を持つ）、`refuse` のどれか
 * @example
 * readPasswordLoginDecision({ login: { id, name, email, totpEnabled: false }, matches: true })
 * // => { type: 'logIn', user: { id, name, email, totpEnabled: false } }
 * @example
 * readPasswordLoginDecision({ login: { id, name, email, totpEnabled: true }, matches: true })
 * // => { type: 'askSecondFactor', userId: id }
 * @example
 * readPasswordLoginDecision({ login: { id, name, email, totpEnabled: true }, matches: false })
 * // => { type: 'refuse' }
 * @example
 * readPasswordLoginDecision({ login: undefined, matches: false })
 * // => { type: 'refuse' }
 */
export const readPasswordLoginDecision = (
  input: z.infer<typeof ReadPasswordLoginDecisionInput>,
) => {
  const { login, matches } = input
  if (login === undefined || !matches) return { type: 'refuse' } as const
  return readFirstStepDecision({ user: login })
}
