import { and, eq, gt, lte } from 'drizzle-orm'
import { Effect } from 'effect'
import { sha256 } from 'hono/utils/crypto'
import * as z from 'zod'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { userTmp } from '@/db'

// 登録のリンクのトークンは、ここで作り、ここでハッシュ化する。テーブルに入るのは
// SHA-256 ハッシュで、このモジュールから出ていくのはメールに書くトークン。テーブルを見られても、
// 他人の登録を終えることはできない。トークンは 256 ビットの乱数なので、ただのハッシュで足りる
// （パスワードと違って、推測できるものが無い）。

const CreateUserTmpInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: '確かめるメールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
    now: z.date().meta({ description: '現在時刻（メールを頼まれた時刻）' }),
    expiresAt: z.date().meta({ description: 'リンクの有効期限' }),
  })
  .readonly()
  .meta({ description: '仮登録のユーザーを登録するための入力' })

/**
 * 仮登録のユーザーを登録する。これからリンクをメールで送るアドレス。リンクに入れるトークンを返す。
 *
 * `users` にはまだ何も書かない。1 つのアドレスが複数の行を持てる（メールごとに 1 行）。送った
 * リンクはどれも期限まで使えるので、もう一度頼んでも、先に届いたメールのリンクは使えるまま。その
 * アドレスの期限切れの行は、同じトランザクション（D1 の batch）で削除する。
 *
 * ```mermaid
 * erDiagram
 *   user_tmp {
 *     string id PK "新しい cuid2"
 *     string email "email（このアドレスの期限切れの行は削除）"
 *     string tokenHash UK "新しいトークンの SHA-256"
 *     datetime expiresAt "expiresAt"
 *     datetime createdAt "now"
 *   }
 * ```
 *
 * @param input.email - 確かめるメールアドレス（前後の空白を除き、小文字にしたもの）
 * @param input.now - 現在時刻（メールを頼まれた時刻）
 * @param input.expiresAt - リンクの有効期限
 * @returns `token`（256 ビットの乱数の 16 進）。どこにも保存しない。失敗すると DatabaseError
 */
export const createUserTmp = Effect.fn('createUserTmp')(function* (
  input: z.infer<typeof CreateUserTmpInput>,
) {
  const token = crypto.getRandomValues(new Uint8Array(32)).toHex()
  // `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では起こらない。起きたら、
  // リクエストの失敗ではなくランタイムの欠陥。
  const tokenHash = yield* Effect.promise(() => sha256(token))
  if (tokenHash === null) {
    return yield* Effect.die('この環境では SHA-256 を使えません')
  }
  yield* Effect.tryPromise({
    try: () =>
      db.batch([
        db
          .delete(userTmp)
          .where(and(eq(userTmp.email, input.email), lte(userTmp.expiresAt, input.now))),
        db.insert(userTmp).values({
          email: input.email,
          tokenHash,
          expiresAt: input.expiresAt,
          createdAt: input.now,
        }),
      ]),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return { token } as const
})

const ReadUserTmpInput = z
  .object({
    token: z.string().brand<'EmailVerificationToken'>().meta({
      description: 'メールのリンクのトークン',
      example: '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b',
    }),
    now: z.date().meta({ description: '現在時刻' }),
  })
  .readonly()
  .meta({ description: '登録のリンクの仮登録のユーザーを探すための入力' })

/**
 * 登録のリンクの仮登録のユーザーを、トークンのハッシュで探す。期限の切れたリンクは見つからない。
 * 一意インデックス `user_tmp_tokenHash_key` で 1 行に絞られる。
 *
 * ```mermaid
 * erDiagram
 *   user_tmp {
 *     string email "読む"
 *     string tokenHash UK "= token の SHA-256"
 *     datetime expiresAt "> now"
 *   }
 * ```
 *
 * ```sql
 * SELECT email FROM user_tmp WHERE tokenHash = ? AND expiresAt > ? LIMIT 1
 * ```
 *
 * @param input.token - メールのリンクのトークン
 * @param input.now - 現在時刻
 * @returns 確かめたアドレス（`email`）。リンクを知らない、または期限切れなら undefined。失敗すると
 * DatabaseError
 */
export const readUserTmp = Effect.fn('readUserTmp')(function* (
  input: z.infer<typeof ReadUserTmpInput>,
) {
  const tokenHash = yield* Effect.promise(() => sha256(input.token))
  if (tokenHash === null) {
    return yield* Effect.die('この環境では SHA-256 を使えません')
  }
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .select({ email: userTmp.email })
        .from(userTmp)
        .where(and(eq(userTmp.tokenHash, tokenHash), gt(userTmp.expiresAt, input.now)))
        .limit(1),
    catch: (cause) => new DatabaseError({ cause }),
  })
  return rows.at(0)
})
