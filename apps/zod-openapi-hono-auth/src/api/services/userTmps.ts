import { and, eq, gt } from 'drizzle-orm'
import { sha256 } from 'hono/utils/crypto'
import * as z from 'zod'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { userTmp } from '@/db'

// 登録のリンクのトークンは、ここで作り、ここでハッシュ化する。テーブルに入るのは SHA-256
// ハッシュで、このモジュールから出ていくのはメールに書くトークン。テーブルを見られても、他人の
// 登録を終えることはできない。
//
// トークンは 256 ビットの乱数なので、パスワードと違って、総当たりに備えた遅いハッシュは要らない。
// hono の `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では起こらない。
// 起きたら、ハッシュ無しで進めずに投げる。

type CreateUserTmpInput = {
  /** 確かめるメールアドレス（前後の空白を除き、小文字にしたもの） */
  readonly email: string
  /** 現在時刻（メールを頼まれた時刻） */
  readonly now: Date
  /** リンクの有効期限 */
  readonly expiresAt: Date
}

/**
 * 仮登録のユーザーを登録する。これからリンクをメールで送るアドレス。リンクに入れるトークンを返す。
 *
 * `users` にはまだ何も書かない。1 つのアドレスが複数の行を持てる（メールごとに 1 行）。送った
 * リンクはどれも期限まで使えるので、もう一度頼んでも、先に届いたメールのリンクは使えるまま。
 * 期限の切れた行は、日次の処理（`deleteStaleRows`）が消す。
 *
 * @returns `token`（256 ビットの乱数の 16 進）。どこにも保存しない
 * @throws DatabaseError
 */
export async function createUserTmp(input: CreateUserTmpInput) {
  const token = crypto.getRandomValues(new Uint8Array(32)).toHex()
  const tokenHash = z.string().parse(await sha256(token))
  try {
    await db.insert(userTmp).values({
      email: input.email,
      tokenHash,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    })
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
  return { token }
}

type ReadUserTmpInput = {
  /** メールのリンクのトークン */
  readonly token: string
  /** 現在時刻 */
  readonly now: Date
}

/**
 * 登録のリンクの仮登録のユーザーを、トークンのハッシュで探す。期限の切れたリンクは見つからない。
 * 一意インデックス `user_tmp_tokenHash_key` で 1 行に絞られる。
 *
 * @returns 確かめたアドレス（`email`）。リンクを知らない、または期限切れなら undefined
 * @throws DatabaseError
 */
export async function readUserTmp(input: ReadUserTmpInput) {
  const tokenHash = z.string().parse(await sha256(input.token))
  try {
    const rows = await db
      .select({ email: userTmp.email })
      .from(userTmp)
      .where(and(eq(userTmp.tokenHash, tokenHash), gt(userTmp.expiresAt, input.now)))
      .limit(1)
    return rows.at(0)
  } catch (cause) {
    throw new DatabaseError({ cause })
  }
}
