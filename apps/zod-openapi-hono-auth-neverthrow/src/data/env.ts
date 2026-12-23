import { env as cloudflareEnv } from 'cloudflare:workers'
import { Result } from 'neverthrow'
import * as z from 'zod'

/**
 * 投げる代わりに `Result` を返す `JSON.parse`。`JSON.parse` は `any` を返すので、型注釈で値を
 * `unknown` にし、スキーマで確かめたものだけを使う。
 */
const parseJson = Result.fromThrowable((value: string) => {
  const parsed: unknown = JSON.parse(value)
  return parsed
})

/**
 * JSON 文字列をパースしたもの。JSON かどうかを、スキーマの規則として先に確かめる。`JSON.parse` が
 * 投げたものを zod は catch しないうえ、メッセージに値の一部（ここでは秘密鍵）が引用されることが
 * ある。
 */
const JsonStringSchema = z
  .string()
  .refine((value) => parseJson(value).isOk(), { error: 'JSON 文字列にしてください' })
  .transform((value) => parseJson(value).unwrapOr(undefined))
  .meta({ description: 'JSON 文字列をパースしたもの' })

const PublicJwkSchema = z
  .object({
    kty: z.literal('OKP').meta({ description: '鍵の種類', example: 'OKP' }),
    crv: z.literal('Ed25519').meta({ description: '曲線', example: 'Ed25519' }),
    x: z.string().min(1).meta({
      description: '公開鍵（base64url）',
      example: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
    }),
    kid: z.string().min(1).meta({
      description: '鍵 ID。JWT ヘッダーの `kid` と照合する',
      example: 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
    }),
    use: z.literal('sig').meta({ description: '用途（署名）', example: 'sig' }),
    alg: z.literal('EdDSA').meta({ description: '署名アルゴリズム', example: 'EdDSA' }),
  })
  .readonly()
  .meta({ description: 'トークンを検証する Ed25519 の公開鍵（JWK）' })

const PrivateJwkSchema = z
  .object({
    kty: z.literal('OKP').meta({ description: '鍵の種類', example: 'OKP' }),
    crv: z.literal('Ed25519').meta({ description: '曲線', example: 'Ed25519' }),
    x: z.string().min(1).meta({
      description: '公開鍵（base64url）',
      example: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
    }),
    d: z.string().min(1).meta({
      description: '秘密鍵（base64url）',
      example: 'nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A',
    }),
    kid: z.string().min(1).meta({
      description: '鍵 ID。JWT ヘッダーの `kid` に書く',
      example: 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
    }),
    alg: z.literal('EdDSA').meta({ description: '署名アルゴリズム', example: 'EdDSA' }),
  })
  .readonly()
  .meta({ description: 'トークンに署名する Ed25519 の秘密鍵（JWK）' })

// 同じ案内を 2 か所に書いているのは、出る場面が違うため: `z.string(…)` は変数が無いとき、
// `.min(…)` と `.regex(…)` は空のときや形が違うとき。
const EnvSchema = z
  .object({
    JWT_PRIVATE_KEY: z
      .string('JWT_PRIVATE_KEY を設定してください（`pnpm keygen` で作成）')
      .min(1, 'JWT_PRIVATE_KEY を設定してください（`pnpm keygen` で作成）')
      .pipe(JsonStringSchema)
      .pipe(PrivateJwkSchema)
      .meta({
        description:
          '`JWT_PRIVATE_KEY` バインディング。トークンに署名する秘密鍵（JWK の JSON 文字列）。',
        example:
          '{"kty":"OKP","crv":"Ed25519","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo","d":"nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A","kid":"NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs","alg":"EdDSA"}',
      }),
    JWT_PUBLIC_KEYS: z
      .string('JWT_PUBLIC_KEYS を設定してください（`pnpm keygen` で作成）')
      .min(1, 'JWT_PUBLIC_KEYS を設定してください（`pnpm keygen` で作成）')
      .pipe(JsonStringSchema)
      .pipe(
        z
          .object({
            keys: z.array(PublicJwkSchema).min(1).readonly().meta({
              description: '公開鍵の一覧。鍵のローテーション中は古い鍵と新しい鍵が入る',
            }),
          })
          .readonly()
          .meta({ description: '公開鍵の集合（JWK Set）' }),
      )
      .meta({
        description:
          '`JWT_PUBLIC_KEYS` バインディング。トークンを検証する公開鍵（JWK Set の JSON 文字列）。`/api/.well-known/jwks.json` でそのまま返す。',
        example:
          '{"keys":[{"kty":"OKP","crv":"Ed25519","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo","kid":"NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs","use":"sig","alg":"EdDSA"}]}',
      }),
    GITHUB_CLIENT_ID: z
      .string('GITHUB_CLIENT_ID を設定してください')
      .min(1, 'GITHUB_CLIENT_ID を設定してください')
      .meta({
        description: '`GITHUB_CLIENT_ID` バインディング。GitHub OAuth App のクライアント ID。',
        example: 'Ov23liAbCdEfGhIjKlMn',
      }),
    GITHUB_CLIENT_SECRET: z
      .string('GITHUB_CLIENT_SECRET を設定してください')
      .min(1, 'GITHUB_CLIENT_SECRET を設定してください')
      .meta({
        description:
          '`GITHUB_CLIENT_SECRET` バインディング。GitHub OAuth App のクライアントシークレット。',
        example: '2f8ac1d0e6b74d5f9a1c3e7b8d0a2c4e6f8b1d3a',
      }),
    GOOGLE_CLIENT_ID: z
      .string('GOOGLE_CLIENT_ID を設定してください')
      .min(1, 'GOOGLE_CLIENT_ID を設定してください')
      .meta({
        description:
          '`GOOGLE_CLIENT_ID` バインディング。Google OAuth クライアントのクライアント ID。',
        // 形だけを示す。本物に似せた値は、GitHub の push protection に止められる。
        example: '<プロジェクト番号>-<英数字>.apps.googleusercontent.com',
      }),
    GOOGLE_CLIENT_SECRET: z
      .string('GOOGLE_CLIENT_SECRET を設定してください')
      .min(1, 'GOOGLE_CLIENT_SECRET を設定してください')
      .meta({
        description:
          '`GOOGLE_CLIENT_SECRET` バインディング。Google OAuth クライアントのクライアントシークレット。',
        example: 'GOCSPX-<英数字>',
      }),
    RESEND_API_KEY: z
      .string('RESEND_API_KEY を設定してください（Resend の API キーは `re_` で始まる）')
      .regex(/^re_/u, 'RESEND_API_KEY を設定してください（Resend の API キーは `re_` で始まる）')
      .meta({
        description:
          '`RESEND_API_KEY` バインディング。メールを送る Resend の API キー。resend-local は `re_` で始まる値なら何でも受け付ける。',
        example: 're_123456789',
      }),
    RESEND_BASE_URL: z
      .url(
        'RESEND_BASE_URL を設定してください（https://api.resend.com、resend-local なら http://localhost:8005）',
      )
      // API キーをこの URL に送る。暗号化しない HTTP は、同じマシンのサーバーにだけ使う。
      .regex(
        /^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$))/u,
        'RESEND_BASE_URL は https にしてください（http は localhost だけ）',
      )
      .meta({
        description:
          '`RESEND_BASE_URL` バインディング。メールの送り先。Resend の API か、開発中にその代わりをする resend-local のサーバー。',
        example: 'https://api.resend.com',
      }),
    MAIL_FROM: z
      .string('MAIL_FROM を設定してください')
      .min(1, 'MAIL_FROM を設定してください')
      .meta({
        description:
          '`MAIL_FROM` バインディング。メールの差出人。Resend で確認済みのドメインのアドレス。',
        example: 'Auth Neverthrow <auth@example.com>',
      }),
    TOTP_ENCRYPTION_KEY: z
      .string(
        'TOTP_ENCRYPTION_KEY を設定してください（256 ビットの base64url。`pnpm keygen` で作成）',
      )
      .regex(
        /^[\w-]{43}$/u,
        'TOTP_ENCRYPTION_KEY を設定してください（256 ビットの base64url。`pnpm keygen` で作成）',
      )
      .meta({
        description:
          '`TOTP_ENCRYPTION_KEY` バインディング。認証アプリの秘密を保存する前に暗号化する AES-256 の鍵（base64url）。',
        example: 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA',
      }),
  })
  .readonly()
  // 変数をまたぐ検査は、すべての変数が単体で正しいときだけ動かす。そうしないと zod がパース途中の
  // 値を渡してくる。
  .refine(
    (value) =>
      value.JWT_PUBLIC_KEYS.keys.some(
        (key) => key.kid === value.JWT_PRIVATE_KEY.kid && key.x === value.JWT_PRIVATE_KEY.x,
      ),
    {
      error: 'JWT_PUBLIC_KEYS には JWT_PRIVATE_KEY の公開鍵（同じ kid と x）を入れてください',
      when: (payload) => payload.issues.length === 0,
    },
  )
  .refine(
    (value) =>
      new Set(value.JWT_PUBLIC_KEYS.keys.map((key) => key.kid)).size ===
      value.JWT_PUBLIC_KEYS.keys.length,
    {
      error: 'JWT_PUBLIC_KEYS の鍵の kid は重複させないでください',
      when: (payload) => payload.issues.length === 0,
    },
  )
  .meta({
    title: 'Worker の環境変数',
    description:
      'この Worker に必要な環境変数。モジュールの読み込み時に 1 度だけパースするので、値の不足や不整合はリクエスト時ではなく起動時に失敗する。',
  })

const result = EnvSchema.safeParse(cloudflareEnv)

if (!result.success) {
  throw new Error(`環境変数が不正です: ${result.error.message}`)
}

export const env = result.data
