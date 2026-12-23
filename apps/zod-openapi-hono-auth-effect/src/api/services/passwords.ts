import { compare, hash } from 'bcryptjs'
import { Effect } from 'effect'
import * as z from 'zod'

import { BCRYPT_COST } from '@/api/constants'

const HashPasswordInput = z
  .object({
    password: z.string().brand<'NewPassword'>().meta({
      description: '登録で入力された平文のパスワード',
      example: 'correct horse battery staple',
    }),
  })
  .readonly()
  .meta({ description: 'パスワードをハッシュ化するための入力' })

const HashedPasswordSchema = z
  .string()
  .regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/u)
  .brand<'HashedPassword'>()
  .meta({
    description:
      'bcrypt のハッシュ。作るのは `hashPassword` だけなので、平文のパスワードが保存されることはない',
    example: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
  })

/**
 * パスワードを bcrypt でハッシュ化する。DB にはアクセスしない。
 *
 * bcrypt はハッシュごとにランダムなソルトを入れるので、同じパスワードでも毎回違うハッシュになる。
 * コスト係数が総当たりを遅くする。結果には `HashedPassword` のブランドが付き、パスワードを保存する
 * service はそれしか受け取らない。
 *
 * ```mermaid
 * flowchart LR
 *   P[password] --> H["bcrypt<br/>ランダムなソルト、コスト 10"] --> C{bcrypt ハッシュの形か}
 *   C -- はい --> R[HashedPassword]
 * ```
 *
 * @param input.password - 登録で入力された平文のパスワード
 * @returns bcrypt のハッシュ（`HashedPassword` のブランド付き）
 */
export const hashPassword = Effect.fn('hashPassword')(function* (
  input: z.infer<typeof HashPasswordInput>,
) {
  const hashed = yield* Effect.promise(() => hash(input.password, BCRYPT_COST))
  return HashedPasswordSchema.parse(hashed)
})

const VerifyPasswordInput = z
  .object({
    password: z.string().brand<'Password'>().meta({
      description: 'ログインで入力された平文のパスワード',
      example: 'correct horse battery staple',
    }),
    hashedPassword: z.string().optional().meta({
      description:
        'データベースから読んだ bcrypt のハッシュ。アドレスにパスワードのログインが無ければ undefined',
      example: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
    }),
  })
  .readonly()
  .meta({ description: 'パスワードをハッシュと照合するための入力' })

/**
 * 平文のパスワードを bcrypt のハッシュと照合する。DB にはアクセスしない。
 *
 * ハッシュが無いとき（アドレスが未登録、またはパスワードでログインしないユーザー）の答えは false。
 * ただし、同じコストで 1 回ハッシュ化してから返す。未登録のアドレスでも間違ったパスワードと同じ
 * 時間がかかるので、応答時間からも、どのアドレスが登録されているかは分からない。
 *
 * ```mermaid
 * flowchart LR
 *   I["password, hashedPassword"] --> Q{ハッシュがあるか}
 *   Q -- はい --> C["bcrypt で照合<br/>（ソルトとコストはハッシュから読む）"] --> R[true / false]
 *   Q -- いいえ --> D["bcrypt でハッシュ化、コスト 10<br/>（同じ時間を使うためだけ）"] --> F[false]
 * ```
 *
 * @param input.password - ログインで入力された平文のパスワード
 * @param input.hashedPassword - データベースから読んだ bcrypt のハッシュ。無ければ undefined
 * @returns パスワードがハッシュと一致するかどうか（ハッシュが無ければ false）
 */
export const verifyPassword = Effect.fn('verifyPassword')(function* (
  input: z.infer<typeof VerifyPasswordInput>,
) {
  const { password, hashedPassword } = input
  if (hashedPassword === undefined) {
    yield* Effect.promise(() => hash(password, BCRYPT_COST))
    return false
  }
  return yield* Effect.promise(() => compare(password, hashedPassword))
})
