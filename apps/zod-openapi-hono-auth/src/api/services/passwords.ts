import { compare, hash } from 'bcryptjs'

import { BCRYPT_COST } from '@/api/constants'

type HashPasswordInput = {
  /**
   * 平文のパスワード。保存する新しいパスワードか、ログイン試行のパスワード（後者は本物の照合と
   * 同じ時間を使うためだけにハッシュ化する）
   */
  readonly password: string
}

/**
 * パスワードを bcrypt でハッシュ化する。DB にはアクセスしない。
 *
 * bcrypt はハッシュごとにランダムなソルトを入れるので、同じパスワードでも毎回違うハッシュになる。
 * コスト係数が総当たりを遅くする。
 *
 * @returns bcrypt のハッシュ
 */
export function hashPassword(input: HashPasswordInput) {
  return hash(input.password, BCRYPT_COST)
}

type VerifyPasswordInput = {
  /** ログイン試行の平文のパスワード */
  readonly password: string
  /** データベースから読んだ bcrypt のハッシュ */
  readonly hashedPassword: string
}

/**
 * 平文のパスワードを bcrypt のハッシュと照合する（ソルトとコストはハッシュから読む）。
 * DB にはアクセスしない。
 *
 * @returns パスワードがハッシュと一致するかどうか
 */
export function verifyPassword(input: VerifyPasswordInput) {
  return compare(input.password, input.hashedPassword)
}
