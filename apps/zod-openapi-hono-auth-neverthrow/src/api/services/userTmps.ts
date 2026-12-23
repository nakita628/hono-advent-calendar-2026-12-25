import { and, eq, lte } from 'drizzle-orm'
import { sha256 } from 'hono/utils/crypto'
import { ok, ResultAsync, safeTry } from 'neverthrow'
import * as z from 'zod'

import { databaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { userTmp } from '@/db'

// 登録のリンクのトークンは、ここで作り、ここでハッシュ化する。テーブルに入るのは
// SHA-256 ハッシュで、このモジュールから出ていくのはメールに書くトークン。テーブルを見られても、
// 他人の登録を終えることはできない。トークンは 256 ビットの乱数なので、ただのハッシュで足りる
// （パスワードと違って、推測できるものが無い）。
//
// hono/utils/crypto の `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では
// 起こらない。起きたら、リクエストの失敗ではなくランタイムの欠陥なので、値では返さずに投げる
// （panic）。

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
export const createUserTmp = (input: z.infer<typeof CreateUserTmpInput>) =>
  safeTry(async function* () {
    const token = crypto.getRandomValues(new Uint8Array(32)).toHex()
    const tokenHash = await sha256(token)
    if (tokenHash === null) {
      throw new Error('この環境では SHA-256 を使えません')
    }
    yield* ResultAsync.fromPromise(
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
      (cause) => databaseError({ cause }),
    )
    return ok({ token } as const)
  })

const ReadUserTmpInput = z
  .object({
    token: z.string().brand<'EmailVerificationToken'>().meta({
      description: 'メールのリンクのトークン',
      example: '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b',
    }),
  })
  .readonly()
  .meta({ description: '登録のリンクの仮登録のユーザーを探すための入力' })

/**
 * 登録のリンクの仮登録のユーザーを、トークンのハッシュで探す。
 * 一意インデックス `user_tmp_tokenHash_key` で 1 行に絞られる。リンクがまだ有効かどうかは、ここでは
 * 決めない。行は `expiresAt` と一緒に返し、時刻は domain が見る。
 *
 * ```mermaid
 * erDiagram
 *   user_tmp {
 *     string email "読む"
 *     string tokenHash UK "= token の SHA-256"
 *     datetime expiresAt "読む"
 *   }
 * ```
 *
 * ```sql
 * SELECT email, expiresAt FROM user_tmp WHERE tokenHash = ? LIMIT 1
 * ```
 *
 * @param input.token - メールのリンクのトークン
 * @returns リンクを送った先のアドレス（`email`）と、リンクの有効期限（`expiresAt`）。知らない
 * リンクなら undefined。失敗すると DatabaseError
 */
export const readUserTmp = (input: z.infer<typeof ReadUserTmpInput>) =>
  safeTry(async function* () {
    const tokenHash = await sha256(input.token)
    if (tokenHash === null) {
      throw new Error('この環境では SHA-256 を使えません')
    }
    const rows = yield* ResultAsync.fromPromise(
      db
        .select({ email: userTmp.email, expiresAt: userTmp.expiresAt })
        .from(userTmp)
        .where(eq(userTmp.tokenHash, tokenHash))
        .limit(1),
      (cause) => databaseError({ cause }),
    )
    return ok(rows.at(0))
  })
