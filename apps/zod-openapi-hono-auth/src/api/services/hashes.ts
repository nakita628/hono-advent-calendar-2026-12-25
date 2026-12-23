import { sha256 } from 'hono/utils/crypto'

type HashSha256Input = {
  /** ハッシュ化する値。サーバーが作った乱数（メールのリンクのトークン、リカバリーコード） */
  readonly value: string
}

/**
 * 値の SHA-256 ハッシュを返す。DB にはアクセスしない。
 *
 * 保存するのはトークンやリカバリーコードそのものではなく、このハッシュ。テーブルを見られても、
 * もとの値は分からない。どれも 80 ビット以上の乱数なので、（パスワードと違って）総当たりに
 * 備えた遅いハッシュは要らない。
 *
 * hono の `sha256` が null を返すのは Web Crypto API が無い環境だけで、Workers では起こらない。
 * 起きたらリクエストの失敗ではなくランタイムの欠陥なので、ハッシュ無しで進めずに投げる。
 *
 * @returns SHA-256 ハッシュ（16 進の 64 文字）
 */
export async function hashSha256(input: HashSha256Input) {
  const hash = await sha256(input.value)
  if (hash === null) {
    throw new Error('この環境では SHA-256 を使えません')
  }
  return hash
}
