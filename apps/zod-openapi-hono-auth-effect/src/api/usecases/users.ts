import { DateTime, Effect, Result } from 'effect'
import * as z from 'zod'

import { REFRESH_TOKEN_FAMILY_MAX_AGE, REFRESH_TOKEN_MAX_AGE } from '@/api/constants'
import * as RefreshTokenDomain from '@/api/domain'
import { ConflictError, UnauthorizedError } from '@/api/errors'
import * as JwtService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTmpService from '@/api/services'

const CreateUserInput = z
  .object({
    token: z.string().brand<'EmailVerificationToken'>().meta({
      description: 'メールで送った登録のリンクのトークン',
      example: '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b',
    }),
    name: z.string().brand<'NewUserName'>().meta({ description: '表示名', example: 'Taro Yamada' }),
    password: z.string().brand<'NewPassword'>().meta({
      description: '平文のパスワード。ここでハッシュ化する',
      example: 'correct horse battery staple',
    }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: '登録を終えるための入力' })

/**
 * メールのリンクのトークンで登録を終え、同時にログインする。
 *
 * メールアドレスは入力に無い。リンクを送った先のアドレスを、仮登録のユーザー（`user_tmp`）から
 * 読む。名前とパスワードは、メールを開いた人がここで決める。他人のアドレスで登録を始めても、その
 * 人が後で確かめるアカウントにパスワードを仕込むことはできない。
 *
 * パスワードは bcrypt でハッシュ化してから保存する。その間にアドレスが登録された場合（GitHub や
 * Google でのログイン、同じリンクを同時に 2 回送った）は、書き込みが一意制約に当たり、
 * ConflictError になる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createUser
 *   participant T as UserTmpService（D1）
 *   participant P as PasswordService
 *   participant S as UserService（D1）
 *   participant D as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>T: readUserTmp
 *   alt リンクを知らない、または期限切れ
 *     T-->>U: undefined
 *     U-->>U: UnauthorizedError
 *   else リンクが通る
 *     T-->>U: email
 *     U->>P: hashPassword
 *     P-->>U: hashedPassword
 *     U->>S: createUser
 *     alt その間に登録された（一意制約）
 *       S-->>U: UniqueConstraintError
 *       U-->>U: ConflictError
 *     else 挿入した（そのアドレスの仮登録の行は削除）
 *       S-->>U: user
 *       U->>D: makeRefreshTokenFamilyExpiry
 *       D-->>U: familyExpiresAt, expiresAt
 *       U->>R: createRefreshTokenFamily
 *       R-->>U: familyId, tokenId
 *       U->>J: signAccessToken
 *       U->>J: signRefreshToken
 *       J-->>U: accessToken, refreshToken
 *     end
 *   end
 * ```
 *
 * @param input.token - メールで送った登録のリンクのトークン
 * @param input.name - 表示名
 * @param input.password - 平文のパスワード。ここでハッシュ化する
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @returns `user`（`id` / `name` / `email` / `totpEnabled`）、`accessToken`、`refreshToken`。
 * リンクが通らなければ UnauthorizedError、アドレスが登録済みなら ConflictError、それ以外の
 * 失敗は DatabaseError
 */
export const createUser = Effect.fn('createUser')(function* (
  input: z.infer<typeof CreateUserInput>,
) {
  const now = yield* DateTime.nowAsDate
  const tmp = yield* UserTmpService.readUserTmp({ token: input.token, now })
  if (tmp === undefined) {
    return yield* new UnauthorizedError({ message: 'リンクが無効か、期限が切れています。' })
  }
  const hashedPassword = yield* PasswordService.hashPassword({ password: input.password })
  const created = yield* Effect.result(
    UserService.createUser({ name: input.name, email: tmp.email, hashedPassword }),
  )
  if (Result.isFailure(created)) {
    // メールを送ってからリンクが開かれるまでの間に、そのアドレスが登録された。
    if (created.failure._tag === 'UniqueConstraintError') {
      return yield* new ConflictError({ message: 'このメールアドレスはすでに登録されています。' })
    }
    return yield* created.failure
  }
  const user = created.success
  const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
    now,
    maxAge: REFRESH_TOKEN_MAX_AGE,
    familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
  })
  const family = yield* RefreshTokenService.createRefreshTokenFamily({
    userId: user.id,
    userAgent: input.userAgent,
    now,
    familyExpiresAt: expiry.familyExpiresAt,
    expiresAt: expiry.expiresAt,
  })
  const accessToken = yield* JwtService.signAccessToken({
    userId: user.id,
    deviceId: family.familyId,
  })
  const refreshToken = yield* JwtService.signRefreshToken({
    userId: user.id,
    familyId: family.familyId,
    tokenId: family.tokenId,
    issuedAt: family.createdAt,
    expiresAt: family.expiresAt,
  })
  return { user, accessToken, refreshToken } as const
})

const ReadMeInput = z
  .object({
    userId: z.string().brand<'UserId'>().meta({
      description: 'ログイン中のユーザーの ID（auth ミドルウェアが検証済み）',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
  })
  .readonly()
  .meta({ description: 'ログイン中のユーザーを読むための入力' })

/**
 * ログイン中のユーザーを返す。
 *
 * アクセストークンはデータベース無しで検証するので、持ち主が退会してからも最大 5 分は有効なままに
 * なる。ここでユーザーを読むので、退会済みのユーザーは見つからない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as readMe
 *   participant S as UserService（D1）
 *   U->>S: readUserById
 *   alt 見つかった
 *     S-->>U: user
 *   else 退会済み
 *     S-->>U: undefined
 *     U-->>U: UnauthorizedError
 *   end
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID（auth ミドルウェアが検証済み）
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。ユーザーが退会済みなら
 * UnauthorizedError、それ以外の失敗は DatabaseError
 */
export const readMe = Effect.fn('readMe')(function* (input: z.infer<typeof ReadMeInput>) {
  const user = yield* UserService.readUserById({ userId: input.userId })
  if (user === undefined) {
    return yield* new UnauthorizedError({ message: 'ログインしていません。' })
  }
  return user
})

const DeleteMeInput = z
  .object({
    userId: z.string().brand<'UserId'>().meta({
      description: 'ログイン中のユーザーの ID（auth ミドルウェアが検証済み）',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
  })
  .readonly()
  .meta({ description: '退会するための入力' })

/**
 * ログイン中のユーザーを退会させる。そのユーザーのログインもすべて終わる。残りのデータは、日次の
 * 処理（`deleteStaleRows`）が消す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteMe
 *   participant S as UserService（D1）
 *   U->>S: leaveUser
 *   S-->>U: 完了（状態を退会に移し、ログインを終わらせた）
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID（auth ミドルウェアが検証済み）
 * @returns なし。失敗すると DatabaseError
 */
export const deleteMe = Effect.fn('deleteMe')(function* (input: z.infer<typeof DeleteMeInput>) {
  yield* UserService.leaveUser({ userId: input.userId })
})
