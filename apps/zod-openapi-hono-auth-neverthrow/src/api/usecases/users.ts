import { err, ok, safeTry } from 'neverthrow'
import * as z from 'zod'

import { REFRESH_TOKEN_FAMILY_MAX_AGE, REFRESH_TOKEN_MAX_AGE } from '@/api/constants'
import * as MailedLinkDomain from '@/api/domain'
import * as RefreshTokenDomain from '@/api/domain'
import { emailAlreadyRegistered, emailVerificationLinkRejected, userNotFound } from '@/api/errors'
import * as JwtService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'
import * as UserTmpService from '@/api/services'

// `yield*` は `Result` の中身を取り出し、エラーならそこで usecase を終えて返す。失敗を見て次の手を
// 決めるところでは、代わりに `ResultAsync` を await し、`Result` を調べる。
//
// メールのリンクが通るかどうかは domain（`MailedLinkDomain`）が判断し、選択型で答える。usecase は
// 答えの `type` を見て、確認済みのアドレスを `accepted` から取り出す。持っているのはこの場合だけ。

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
 * EmailAlreadyRegistered になる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createUser
 *   participant T as UserTmpService（D1）
 *   participant M as MailedLinkDomain
 *   participant P as PasswordService
 *   participant S as UserService（D1）
 *   participant D as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>T: readUserTmp
 *   T-->>U: email と expiresAt（知らないリンクなら undefined）
 *   U->>M: readEmailVerificationLink
 *   alt rejected（知らない、または期限切れ）
 *     M-->>U: アドレスは無い（EmailVerificationLinkRejected）
 *   else accepted
 *     M-->>U: 確認済みの email
 *     U->>P: hashPassword
 *     P-->>U: hashedPassword
 *     U->>S: createUser
 *     alt その間に登録された（一意制約）
 *       S-->>U: UniqueConstraintError
 *       U-->>U: EmailAlreadyRegistered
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
 * リンクが通らなければ EmailVerificationLinkRejected、アドレスが登録済みなら
 * EmailAlreadyRegistered、それ以外の失敗は DatabaseError
 */
export const createUser = (input: z.infer<typeof CreateUserInput>) =>
  safeTry(async function* () {
    const now = new Date()
    const tmp = yield* UserTmpService.readUserTmp({ token: input.token })
    const link = MailedLinkDomain.readEmailVerificationLink({ tmp, now })
    if (link.type === 'rejected') {
      return err(emailVerificationLinkRejected())
    }
    const hashedPassword = await PasswordService.hashPassword({ password: input.password })
    const created = await UserService.createUser({
      name: input.name,
      email: link.email,
      hashedPassword,
    })
    if (created.isErr()) {
      // メールを送ってからリンクが開かれるまでの間に、そのアドレスが登録された。
      if (created.error.type === 'UniqueConstraintError') {
        return err(emailAlreadyRegistered())
      }
      return err(created.error)
    }
    const user = created.value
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
    const accessToken = await JwtService.signAccessToken({
      userId: user.id,
      deviceId: family.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: user.id,
      familyId: family.familyId,
      tokenId: family.tokenId,
      issuedAt: family.createdAt,
      expiresAt: family.expiresAt,
    })
    return ok({ user, accessToken, refreshToken } as const)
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
 *     U-->>U: UserNotFound
 *   end
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID（auth ミドルウェアが検証済み）
 * @returns ユーザー（`id` / `name` / `email` / `totpEnabled`）。ユーザーが退会済みなら
 * UserNotFound、それ以外の失敗は DatabaseError
 */
export const readMe = (input: z.infer<typeof ReadMeInput>) =>
  safeTry(async function* () {
    const user = yield* UserService.readUserById({ userId: input.userId })
    if (user === undefined) {
      return err(userNotFound())
    }
    return ok(user)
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
export const deleteMe = (input: z.infer<typeof DeleteMeInput>) =>
  safeTry(async function* () {
    yield* UserService.leaveUser({ userId: input.userId })
    return ok()
  })
