import { Effect } from 'effect'
import { EncryptJWT, jwtDecrypt } from 'jose'
import { Secret, TOTP } from 'otpauth'
import * as z from 'zod'

import { env } from '@/data'

// 認証アプリのコードは TOTP（RFC 6238）。作るのも確かめるのも otpauth に任せる。SHA-1・6 桁・
// 30 秒ごとに新しいコード。どの認証アプリも対応している値。
//
// コードは秘密そのものと照らし合わせるので、秘密はパスワードのようにハッシュでは保存できない。
// 暗号化して保存する。jose が TOTP_ENCRYPTION_KEY の鍵で JWE（`dir` + A256GCM）を作る。
// データベースを見られても、コードは作れない。ユーザー ID を JWE の `sub` に入れ、一緒に
// 認証させる。あるユーザーの暗号化済みの秘密を、別のユーザーの行に入れても使えない。
const encryptionKey = { kty: 'oct', k: env.TOTP_ENCRYPTION_KEY } as const

const CreateTotpSecretInput = z
  .object({
    userId: z.string().meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    email: z.string().meta({
      description: 'ユーザーのメールアドレス。認証アプリがラベルとして表示する',
      example: 'taro@example.com',
    }),
  })
  .readonly()
  .meta({ description: 'TOTP の秘密を作るための入力' })

/**
 * 認証アプリに入れる TOTP の秘密を作る。DB にはアクセスしない。
 *
 * 秘密は 160 ビットの乱数（RFC 4226 が勧める長さ）。3 つの形で返す。アプリに手で入力する base32、
 * QR コードにする鍵 URI（`otpauth://totp/...`）、保存するための暗号化したもの。
 *
 * ```mermaid
 * flowchart LR
 *   R[乱数 20 バイト] --> S["secret（base32）"]
 *   S --> U["鍵 URI<br/>otpauth://totp/issuer:email?secret&algorithm=SHA1&digits=6&period=30"]
 *   S --> E["EncryptJWT（jose）<br/>dir + A256GCM, sub = userId"] --> C[encryptedSecret]
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.email - ユーザーのメールアドレス。認証アプリがラベルとして表示する
 * @returns `secret`（base32）、`uri`（鍵 URI）、`encryptedSecret`（保存する JWE）
 */
export const createTotpSecret = Effect.fn('createTotpSecret')(function* (
  input: z.infer<typeof CreateTotpSecretInput>,
) {
  const totp = new TOTP({
    issuer: 'zod-openapi-hono-auth-effect',
    label: input.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: new Secret({ size: 20 }),
  })
  const encryptedSecret = yield* Effect.promise(() =>
    new EncryptJWT({ secret: totp.secret.base32 })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setSubject(input.userId)
      .encrypt(encryptionKey),
  )
  return { secret: totp.secret.base32, uri: totp.toString(), encryptedSecret } as const
})

const VerifyTotpCodeInput = z
  .object({
    userId: z.string().meta({ description: 'ユーザー ID', example: 'tz4a98xxat96iws9zmbrgj3a' }),
    encryptedSecret: z.string().meta({
      description: '保存してある、そのユーザーの暗号化した TOTP の秘密（JWE）',
      example:
        'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..MTIzNDU2Nzg5MDEy.Y2lwaGVydGV4dA.dGFnMTIzNDU2Nzg5MDEyMzQ',
    }),
    code: z.string().meta({ description: '入力された 6 桁の数字', example: '492039' }),
    now: z.date().meta({ description: '現在時刻' }),
    afterCounter: z.number().optional().meta({
      description:
        '最後に受け付けたコードの時間ステップ。まだ無ければ undefined。この時間ステップ以前のコードは断る',
      example: 59190720,
    }),
  })
  .readonly()
  .meta({ description: '認証アプリのコードを確かめるための入力' })

const EncryptedTotpSecretSchema = z
  .object({
    secret: z.string().meta({
      description: 'TOTP の秘密（base32）',
      example: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
    }),
  })
  .readonly()
  .meta({ description: 'TOTP の秘密の JWE に入っているもの' })

/**
 * 認証アプリのコードを、ユーザーの秘密と照らし合わせる。DB にはアクセスしない。
 *
 * いまの時間ステップのコードが通る。1 つ前と 1 つ後のコードも通す。スマートフォンの時計は
 * ぴったり合っていないことが多い。コードが使えるのは 1 回だけ。呼び出し側は返ってきた時間ステップを
 * 保存し、次は `afterCounter` として渡す。その時間ステップ以前のコードは、正しくても断る。比較は
 * otpauth が一定時間で行う。
 *
 * 復号できない JWE（鍵が変わった、行が別のユーザーのもの）は、間違ったコードではなくサーバーの
 * 欠陥。ここでは受けずにそのまま投げる。
 *
 * ```mermaid
 * flowchart LR
 *   C[encryptedSecret] --> D["jwtDecrypt（jose）<br/>dir + A256GCM、sub は userId に限る"] --> S[secret]
 *   S --> V{"TOTP.validate（otpauth）<br/>code, now, window 1, afterCounter"}
 *   V -- "afterCounter より後の時間ステップと一致" --> N[コードの時間ステップ]
 *   V -- "一致しない" --> U[undefined]
 * ```
 *
 * @param input.userId - ユーザー ID
 * @param input.encryptedSecret - 保存してある、そのユーザーの暗号化した TOTP の秘密（JWE）
 * @param input.code - 入力された 6 桁の数字
 * @param input.now - 現在時刻
 * @param input.afterCounter - 最後に受け付けたコードの時間ステップ。まだ無ければ undefined
 * @returns 正しければコードの時間ステップ。間違っている、または使用済みなら undefined
 */
export const verifyTotpCode = Effect.fn('verifyTotpCode')(function* (
  input: z.infer<typeof VerifyTotpCodeInput>,
) {
  const decrypted = yield* Effect.promise(() =>
    jwtDecrypt(input.encryptedSecret, encryptionKey, {
      subject: input.userId,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    }),
  )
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
})

/**
 * 2 段階認証を有効にするユーザーのリカバリーコードを作る。DB にはアクセスしない。
 *
 * 80 ビットの乱数のコードを 10 個。base32 を 4 文字ずつ 4 組に区切る（`JBSW-Y3DP-EHPK-3PXP`）。
 * スマートフォンを失くした日のために、認証アプリのコードの代わりに 1 回だけログインできる。
 *
 * ```mermaid
 * flowchart LR
 *   R["乱数 10 バイト<br/>（10 回）"] --> B[base32 で 16 文字] --> G["XXXX-XXXX-XXXX-XXXX"]
 * ```
 *
 * @returns 10 個のリカバリーコード
 */
export const createRecoveryCodes = Effect.fn('createRecoveryCodes')(() =>
  Effect.sync(() =>
    Array.from({ length: 10 }, () =>
      new Secret({ size: 10 }).base32.replaceAll(/(?<group>.{4})(?=.)/gu, '$<group>-'),
    ),
  ),
)
