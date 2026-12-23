import { EncryptJWT, jwtDecrypt } from 'jose'
import { Secret, TOTP } from 'otpauth'
import * as z from 'zod'

import { env } from '@/data'

// 認証アプリのコードは TOTP（RFC 6238）。作るのも確かめるのも otpauth に任せる。SHA-1・6 桁・
// 30 秒ごとに新しいコード。どの認証アプリも対応している値。
//
// コードは秘密そのものと照らし合わせるので、秘密はパスワードのようにハッシュでは保存できない。
// 暗号化して保存する。jose が TOTP_ENCRYPTION_KEY の鍵で JWE（`dir` + A256GCM）を作る。
// データベースを見られても、コードは作れない。ユーザー ID を JWE の `sub` に入れ、一緒に認証
// させる。あるユーザーの暗号化済みの秘密を、別のユーザーの行に入れても使えない。
const encryptionKey = { kty: 'oct', k: env.TOTP_ENCRYPTION_KEY } as const

// JWE の中身。
const EncryptedTotpSecretSchema = z.object({ secret: z.string() })

type CreateTotpSecretInput = {
  /** ユーザー ID */
  readonly userId: string
  /** ユーザーのメールアドレス。認証アプリがラベルとして表示する */
  readonly email: string
}

/**
 * 認証アプリに入れる TOTP の秘密を作る。DB にはアクセスしない。
 *
 * 秘密は 160 ビットの乱数（RFC 4226 が勧める長さ）。3 つの形で返す。アプリに手で入力する
 * base32、QR コードにする鍵 URI（`otpauth://totp/...`）、保存するための暗号化したもの。
 *
 * @returns `secret`（base32）、`uri`（鍵 URI）、`encryptedSecret`（保存する JWE）
 */
export async function createTotpSecret(input: CreateTotpSecretInput) {
  const totp = new TOTP({
    issuer: 'zod-openapi-hono-auth',
    label: input.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: new Secret({ size: 20 }),
  })
  const encryptedSecret = await new EncryptJWT({ secret: totp.secret.base32 })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setSubject(input.userId)
    .encrypt(encryptionKey)
  return { secret: totp.secret.base32, uri: totp.toString(), encryptedSecret }
}

type VerifyTotpCodeInput = {
  /** ユーザー ID */
  readonly userId: string
  /** 保存してある、そのユーザーの暗号化した TOTP の秘密（JWE） */
  readonly encryptedSecret: string
  /** 入力された 6 桁の数字 */
  readonly code: string
  /** 現在時刻 */
  readonly now: Date
  /**
   * 最後に受け付けたコードの時間ステップ。まだ無ければ undefined。この時間ステップ以前の
   * コードは断る
   */
  readonly afterCounter: number | undefined
}

/**
 * 認証アプリのコードを、ユーザーの秘密と照らし合わせる。DB にはアクセスしない。
 *
 * いまの時間ステップのコードが通る。1 つ前と 1 つ後のコードも通す。スマートフォンの時計は
 * ぴったり合っていないことが多い。コードが使えるのは 1 回だけ。呼び出し側は返ってきた時間
 * ステップを保存し、次は `afterCounter` として渡す。その時間ステップ以前のコードは、正しくても
 * 断る。比較は otpauth が一定時間で行う。
 *
 * 復号できない JWE（鍵が変わった、行が別のユーザーのもの）は、間違ったコードではなくサーバーの
 * 欠陥。ここでは受けずにそのまま投げる。
 *
 * @returns 正しければコードの時間ステップ。間違っている、または使用済みなら undefined
 */
export async function verifyTotpCode(input: VerifyTotpCodeInput) {
  const decrypted = await jwtDecrypt(input.encryptedSecret, encryptionKey, {
    subject: input.userId,
    keyManagementAlgorithms: ['dir'],
    contentEncryptionAlgorithms: ['A256GCM'],
  })
  const totp = new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(EncryptedTotpSecretSchema.parse(decrypted.payload).secret),
  })
  const delta = totp.validate({
    token: input.code,
    timestamp: input.now.getTime(),
    window: 1,
    afterCounter: input.afterCounter,
  })
  if (delta === null) {
    return undefined
  }
  return totp.counter({ timestamp: input.now.getTime() }) + delta
}

/**
 * 2 段階認証を有効にするユーザーのリカバリーコードを作る。DB にはアクセスしない。
 *
 * 80 ビットの乱数のコードを 10 個。base32 を 4 文字ずつ 4 組に区切る（`JBSW-Y3DP-EHPK-3PXP`）。
 * スマートフォンを失くした日のために、認証アプリのコードの代わりに 1 回だけログインできる。
 *
 * @returns 10 個のリカバリーコード
 */
export function createRecoveryCodes() {
  return Array.from({ length: 10 }, () =>
    new Secret({ size: 10 }).base32.replaceAll(/(?<group>.{4})(?=.)/gu, '$<group>-'),
  )
}
