import { createRoute, z } from '@hono/zod-openapi'

export const ValidationIssueSchema = z
  .object({
    field: z.string().openapi({ description: '問題のある項目のパス' }),
    message: z.string().openapi({ description: '何が問題か' }),
  })
  .readonly()
  .openapi({
    required: ['field', 'message'],
    description: '検証に通らなかった項目。',
    example: { field: 'email', message: 'メールアドレスの形式が正しくありません' },
  })
  .openapi('ValidationIssue')

export const ValidationIssueListSchema = z
  .array(ValidationIssueSchema)
  .readonly()
  .openapi({ description: '検証に通らなかった項目の一覧。' })
  .openapi('ValidationIssueList')

export const ValidationProblemSchema = z
  .object({
    type: z
      .literal('/problems/validation-failed')
      .openapi({ description: '問題の種類の識別子（相対 URI 参照）' }),
    title: z.literal('Validation Failed').openapi({ description: '問題の種類の短い要約' }),
    status: z
      .literal(422)
      .openapi({ description: 'HTTP のステータスコード（RFC 9457 に従って本文にも入れる）' }),
    detail: z.string().openapi({ description: '今回の問題の説明' }),
    instance: z.string().openapi({ description: '今回の問題の URI 参照（リクエストのパス）' }),
    errors: ValidationIssueListSchema.openapi({ description: '問題のある項目' }),
  })
  .readonly()
  .openapi({
    required: ['type', 'title', 'status', 'detail', 'instance', 'errors'],
    description: '検証に通らなかったリクエストの problem details（RFC 9457）。',
    example: {
      type: '/problems/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。',
      instance: '/api/users',
      errors: [{ field: 'email', message: 'メールアドレスの形式が正しくありません' }],
    },
  })
  .openapi('ValidationProblem')

export const InternalServerProblemSchema = z
  .object({
    type: z
      .literal('/problems/internal-server-error')
      .openapi({ description: '問題の種類の識別子（相対 URI 参照）' }),
    title: z.literal('Internal Server Error').openapi({ description: '問題の種類の短い要約' }),
    status: z
      .literal(500)
      .openapi({ description: 'HTTP のステータスコード（RFC 9457 に従って本文にも入れる）' }),
    detail: z.string().openapi({ description: '今回の問題の説明' }),
    instance: z.string().openapi({ description: '今回の問題の URI 参照（リクエストのパス）' }),
  })
  .readonly()
  .openapi({
    required: ['type', 'title', 'status', 'detail', 'instance'],
    description: 'サーバーの想定外の失敗に対する problem details（RFC 9457）。',
    example: {
      type: '/problems/internal-server-error',
      title: 'Internal Server Error',
      status: 500,
      detail: '予期しないエラーが発生しました。',
      instance: '/api/me',
    },
  })
  .openapi('InternalServerProblem')

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email({ error: 'メールアドレスの形式が正しくありません' })
      .max(254, { error: 'メールアドレスは254文字以内で入力してください' }),
  )
  .openapi({
    description:
      'メールアドレス（RFC の形式、254 文字以内）。zod が前後の空白を除き、小文字にする。',
    example: 'taro@example.com',
  })
  .openapi('Email')

export const CreateEmailVerificationRequestSchema = z
  .object({
    email: EmailSchema.openapi({ description: '登録するメールアドレス。リンクはここに届く' }),
  })
  .readonly()
  .openapi({
    required: ['email'],
    description: '登録を始める入力。',
    example: { email: 'taro@example.com' },
  })
  .openapi('CreateEmailVerificationRequest')

export const UserIdSchema = z
  .cuid2()
  .openapi({
    description: 'ユーザー ID（サーバーが発行する cuid2）。',
    example: 'tz4a98xxat96iws9zmbrgj3a',
  })
  .openapi('UserId')

export const UserNameSchema = z
  .string()
  .openapi({ description: '表示名。', example: 'Taro Yamada' })
  .openapi('UserName')

export const UserSchema = z
  .object({
    id: UserIdSchema.openapi({ description: 'ユーザー ID' }),
    name: UserNameSchema.openapi({ description: '表示名' }),
    email: EmailSchema.openapi({ description: 'メールアドレス' }),
    totpEnabled: z
      .boolean()
      .openapi({
        description: '2 段階認証が有効か（有効なら、ログインに認証アプリのコードも要る）',
      }),
  })
  .readonly()
  .openapi({
    required: ['id', 'name', 'email', 'totpEnabled'],
    description: 'ログイン中のユーザー。',
    example: {
      id: 'tz4a98xxat96iws9zmbrgj3a',
      name: 'Taro Yamada',
      email: 'taro@example.com',
      totpEnabled: false,
    },
  })
  .openapi('User')

export const UnauthorizedProblemSchema = z
  .object({
    type: z
      .literal('/problems/unauthorized')
      .openapi({ description: '問題の種類の識別子（相対 URI 参照）' }),
    title: z.literal('Unauthorized').openapi({ description: '問題の種類の短い要約' }),
    status: z
      .literal(401)
      .openapi({ description: 'HTTP のステータスコード（RFC 9457 に従って本文にも入れる）' }),
    detail: z.string().openapi({ description: '今回の問題の説明' }),
    instance: z.string().openapi({ description: '今回の問題の URI 参照（リクエストのパス）' }),
  })
  .readonly()
  .openapi({
    required: ['type', 'title', 'status', 'detail', 'instance'],
    description: '認証に失敗した、またはログインしていないときの problem details（RFC 9457）。',
    example: {
      type: '/problems/unauthorized',
      title: 'Unauthorized',
      status: 401,
      detail: 'ログインしていません。',
      instance: '/api/me',
    },
  })
  .openapi('UnauthorizedProblem')

export const ConflictProblemSchema = z
  .object({
    type: z
      .literal('/problems/conflict')
      .openapi({ description: '問題の種類の識別子（相対 URI 参照）' }),
    title: z.literal('Conflict').openapi({ description: '問題の種類の短い要約' }),
    status: z
      .literal(409)
      .openapi({ description: 'HTTP のステータスコード（RFC 9457 に従って本文にも入れる）' }),
    detail: z.string().openapi({ description: '今回の問題の説明' }),
    instance: z.string().openapi({ description: '今回の問題の URI 参照（リクエストのパス）' }),
  })
  .readonly()
  .openapi({
    required: ['type', 'title', 'status', 'detail', 'instance'],
    description: 'いまの状態に合わないリクエストに対する problem details（RFC 9457）。',
    example: {
      type: '/problems/conflict',
      title: 'Conflict',
      status: 409,
      detail: 'このメールアドレスはすでに登録されています。',
      instance: '/api/users',
    },
  })
  .openapi('ConflictProblem')

export const EmailVerificationTokenSchema = z
  .string()
  .max(64)
  .openapi({
    description:
      '登録のメールのリンクに入れるトークン（256bit の乱数を 16 進で表したもの）。これを持っている人は\nそのアドレスのメールを読める人なので、アドレスの確認になる。サーバーが保存するのは SHA-256\nハッシュだけ。',
    example: '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b',
  })
  .openapi('EmailVerificationToken')

export const NewUserNameSchema = z
  .string({ error: '名前は文字列で入力してください' })
  .trim()
  .min(1, { error: '名前を入力してください' })
  .max(50, { error: '名前は50文字以内で入力してください' })
  .openapi({
    description: '登録時の表示名（1〜50 文字。zod が前後の空白を除く）。',
    example: 'Taro Yamada',
  })
  .openapi('NewUserName')

export const NewPasswordSchema = z
  .string({ error: 'パスワードは文字列で入力してください' })
  .min(8, { error: 'パスワードは8文字以上で入力してください' })
  .max(72, { error: 'パスワードは72文字以内で入力してください' })
  .refine((value) => new TextEncoder().encode(value).length <= 72, {
    error: 'パスワードは72バイト以内で入力してください',
  })
  .openapi({
    description:
      '登録時の平文のパスワード（8〜72 文字、かつ UTF-8 で 72 バイト以内。bcrypt が先頭の 72 バイトしか読まないため）。',
    example: 'correct-horse-battery-staple',
  })
  .openapi('NewPassword')

export const CreateUserRequestSchema = z
  .object({
    token: EmailVerificationTokenSchema.openapi({ description: 'メールのリンクのトークン' }),
    name: NewUserNameSchema.openapi({ description: '表示名（zod が前後の空白を除く）' }),
    password: NewPasswordSchema.openapi({ description: 'パスワード' }),
  })
  .readonly()
  .openapi({
    required: ['token', 'name', 'password'],
    description: '登録を終える入力。メールアドレスは無い。リンクを送った先のアドレスで登録する。',
    example: {
      token: '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b',
      name: 'Taro Yamada',
      password: 'correct-horse-battery-staple',
    },
  })
  .openapi('CreateUserRequest')

export const CreatePasswordResetRequestSchema = z
  .object({
    email: EmailSchema.openapi({ description: 'アカウントのメールアドレス。リンクはここに届く' }),
  })
  .readonly()
  .openapi({
    required: ['email'],
    description: 'パスワードの再設定を頼む入力。',
    example: { email: 'taro@example.com' },
  })
  .openapi('CreatePasswordResetRequest')

export const PasswordResetTokenSchema = z
  .string()
  .max(64)
  .openapi({
    description:
      'パスワード再設定のメールのリンクに入れるトークン（256bit の乱数を 16 進で表したもの）。使えるのは\n1 回だけで、有効期限は 30 分。サーバーが保存するのは SHA-256 ハッシュだけ。',
    example: '9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b',
  })
  .openapi('PasswordResetToken')

export const UpdatePasswordRequestSchema = z
  .object({
    token: PasswordResetTokenSchema.openapi({ description: 'メールのリンクのトークン' }),
    password: NewPasswordSchema.openapi({ description: '新しいパスワード' }),
  })
  .readonly()
  .openapi({
    required: ['token', 'password'],
    description: '新しいパスワードを設定する入力。',
    example: {
      token: '9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b',
      password: 'correct-horse-battery-staple',
    },
  })
  .openapi('UpdatePasswordRequest')

export const SecondFactorChallengeSchema = z
  .object({
    secondFactor: z
      .literal('totp')
      .openapi({ description: '2 段階目: 認証アプリのコード（またはリカバリーコード）' }),
  })
  .readonly()
  .openapi({
    required: ['secondFactor'],
    description: '1 段階目を通ったログインに、まだ残っていること。',
    example: { secondFactor: 'totp' },
  })
  .openapi('SecondFactorChallenge')

export const TooManyRequestsProblemSchema = z
  .object({
    type: z
      .literal('/problems/too-many-requests')
      .openapi({ description: '問題の種類の識別子（相対 URI 参照）' }),
    title: z.literal('Too Many Requests').openapi({ description: '問題の種類の短い要約' }),
    status: z
      .literal(429)
      .openapi({ description: 'HTTP のステータスコード（RFC 9457 に従って本文にも入れる）' }),
    detail: z.string().openapi({ description: '今回の問題の説明' }),
    instance: z.string().openapi({ description: '今回の問題の URI 参照（リクエストのパス）' }),
  })
  .readonly()
  .openapi({
    required: ['type', 'title', 'status', 'detail', 'instance'],
    description: '試行が多すぎるときの problem details（RFC 9457）。',
    example: {
      type: '/problems/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail:
        'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。',
      instance: '/api/session/second-factor',
    },
  })
  .openapi('TooManyRequestsProblem')

export const PasswordSchema = z
  .string({ error: 'パスワードは文字列で入力してください' })
  .min(1, { error: 'パスワードを入力してください' })
  .max(72, { error: 'パスワードは72文字以内で入力してください' })
  .refine((value) => new TextEncoder().encode(value).length <= 72, {
    error: 'パスワードは72バイト以内で入力してください',
  })
  .openapi({
    description: 'ログイン時の平文のパスワード（72 文字以内、かつ UTF-8 で 72 バイト以内）。',
    example: 'correct-horse-battery-staple',
  })
  .openapi('Password')

export const CreateSessionRequestSchema = z
  .object({
    email: EmailSchema.openapi({ description: 'メールアドレス' }),
    password: PasswordSchema.openapi({ description: 'パスワード' }),
  })
  .readonly()
  .openapi({
    required: ['email', 'password'],
    description: 'ログインの入力。',
    example: { email: 'taro@example.com', password: 'correct-horse-battery-staple' },
  })
  .openapi('CreateSessionRequest')

export const SecondFactorTokenSchema = z
  .string()
  .max(2048)
  .openapi({
    description:
      '2 段階目のトークン: EdDSA で署名した JWT（`typ: 2fa+jwt`）。ログインの 1 段階目（パスワード・\nGitHub・Google）を通り、2 段階目を待っていることを表す。有効期限は 10 分で、HttpOnly の Cookie で\nだけ運ばれる。これだけではログインにならない。`typ` と `aud` がほかのトークンと違う。',
    example:
      'eyJhbGciOiJFZERTQSIsInR5cCI6IjJmYStqd3QiLCJraWQiOiIxIn0.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
  })
  .openapi('SecondFactorToken')

export const SecondFactorCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^([0-9]{6}|[A-Z2-7]{4}(-[A-Z2-7]{4}){3})$/, {
    error: '6桁のコード、またはリカバリーコードを入力してください',
  })
  .max(19)
  .openapi({
    description:
      '2 段階目を通すもの: 認証アプリのコード（6 桁の数字）か、リカバリーコード（4 文字 × 4 組）。\nzod が前後の空白を除き、大文字にする。',
    example: '492039',
  })
  .openapi('SecondFactorCode')

export const CreateSessionSecondFactorRequestSchema = z
  .object({
    code: SecondFactorCodeSchema.openapi({
      description: '認証アプリのコード、またはリカバリーコード',
    }),
  })
  .readonly()
  .openapi({
    required: ['code'],
    description: 'ログインの 2 段階目の入力。',
    example: { code: '492039' },
  })
  .openapi('CreateSessionSecondFactorRequest')

export const RefreshTokenSchema = z
  .string()
  .max(2048)
  .openapi({
    description:
      'リフレッシュトークン: EdDSA で署名した JWT（`typ: rt+jwt`）。1 回のログイン（`sid`）と、その\nログインの中の 1 つのトークン（`jti`）を指す。HttpOnly の Cookie でだけ運ばれる。',
    example:
      'eyJhbGciOiJFZERTQSIsInR5cCI6InJ0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
  })
  .openapi('RefreshToken')

export const DeviceIdSchema = z
  .cuid2({ error: '端末 ID の形式が正しくありません' })
  .openapi({
    description: 'ログイン中の端末の ID（サーバーが発行する cuid2）。',
    example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
  })
  .openapi('DeviceId')

export const DeviceSchema = z
  .object({
    id: DeviceIdSchema.openapi({ description: '端末 ID' }),
    name: z
      .string()
      .openapi({
        description: 'ブラウザと OS の名前（User-Agent から作る。分からなければ「不明な端末」）',
      }),
    createdAt: z
      .date()
      .transform((date) => date.toISOString())
      .openapi({ description: 'ログインした日時（ISO 8601）' }),
    lastUsedAt: z
      .date()
      .transform((date) => date.toISOString())
      .openapi({ description: '最後に使った日時（ISO 8601）' }),
    current: z.boolean().openapi({ description: 'この端末か' }),
  })
  .readonly()
  .openapi({
    required: ['id', 'name', 'createdAt', 'lastUsedAt', 'current'],
    description:
      'ログイン中の端末。ログイン 1 回を 1 台と数えるので、同じ機械でもブラウザが違えば別の端末になる。',
    example: {
      id: 'rf9a2b3c4d5e6f7g8h9i0j1k',
      name: 'Chrome（macOS）',
      createdAt: '2026-12-01T00:00:00.000Z',
      lastUsedAt: '2026-12-02T00:00:00.000Z',
      current: true,
    },
  })
  .openapi('Device')

export const DeviceListSchema = z
  .array(DeviceSchema)
  .readonly()
  .openapi({ description: 'ログイン中の端末の一覧（最後に使った順）。' })
  .openapi('DeviceList')

export const TotpSecretSchema = z
  .string()
  .openapi({
    description:
      '認証アプリがコードを作るもとになる秘密（160bit の乱数を base32 で表したもの）。設定の途中で 1 回だけ見せる。',
    example: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
  })
  .openapi('TotpSecret')

export const TotpUriSchema = z
  .string()
  .openapi({
    description:
      '秘密を鍵 URI（`otpauth://totp/...`）にしたもの。認証アプリは QR コードからこれを読む。',
    example:
      'otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30',
  })
  .openapi('TotpUri')

export const TotpSetupSchema = z
  .object({
    secret: TotpSecretSchema.openapi({ description: '秘密。認証アプリに手で入力するときに使う' }),
    uri: TotpUriSchema.openapi({ description: '秘密の鍵 URI。QR コードにして見せる' }),
  })
  .readonly()
  .openapi({
    required: ['secret', 'uri'],
    description: '2 段階認証の設定で、認証アプリに入れる秘密。',
    example: {
      secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
      uri: 'otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30',
    },
  })
  .openapi('TotpSetup')

export const RecoveryCodeSchema = z
  .string()
  .openapi({
    description:
      'リカバリーコード: 認証アプリのコードの代わりに、1 回だけログインできる（80bit の乱数を base32 で表したもの）。',
    example: 'JBSW-Y3DP-EHPK-3PXP',
  })
  .openapi('RecoveryCode')

export const RecoveryCodeListSchema = z
  .array(RecoveryCodeSchema)
  .readonly()
  .openapi({ description: 'リカバリーコードの一覧。' })
  .openapi('RecoveryCodeList')

export const RecoveryCodesSchema = z
  .object({
    recoveryCodes: RecoveryCodeListSchema.openapi({
      description: '10 個のコード。それぞれ、認証アプリのコードの代わりに 1 回だけログインできる',
    }),
  })
  .readonly()
  .openapi({
    required: ['recoveryCodes'],
    description: '2 段階認証を有効にしたばかりのユーザーのリカバリーコード。',
    example: { recoveryCodes: ['JBSW-Y3DP-EHPK-3PXP', 'KRSX-G5BA-ONSW-G4TF'] },
  })
  .openapi('RecoveryCodes')

export const ForbiddenProblemSchema = z
  .object({
    type: z
      .literal('/problems/forbidden')
      .openapi({ description: '問題の種類の識別子（相対 URI 参照）' }),
    title: z.literal('Forbidden').openapi({ description: '問題の種類の短い要約' }),
    status: z
      .literal(403)
      .openapi({ description: 'HTTP のステータスコード（RFC 9457 に従って本文にも入れる）' }),
    detail: z.string().openapi({ description: '今回の問題の説明' }),
    instance: z.string().openapi({ description: '今回の問題の URI 参照（リクエストのパス）' }),
  })
  .readonly()
  .openapi({
    required: ['type', 'title', 'status', 'detail', 'instance'],
    description: 'ログイン中だが、コードが正しくないときの problem details（RFC 9457）。',
    example: {
      type: '/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'コードが違います。',
      instance: '/api/me/totp',
    },
  })
  .openapi('ForbiddenProblem')

export const TotpCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, { error: '6桁のコードを入力してください' })
  .max(6)
  .openapi({
    description:
      '認証アプリのコード（RFC 6238 の TOTP。30 秒ごとに変わる 6 桁の数字。zod が前後の空白を除く）。',
    example: '492039',
  })
  .openapi('TotpCode')

export const UpdateMeTotpRequestSchema = z
  .object({ code: TotpCodeSchema.openapi({ description: '設定したばかりの認証アプリのコード' }) })
  .readonly()
  .openapi({
    required: ['code'],
    description: '2 段階認証の設定を確かめる入力。',
    example: { code: '492039' },
  })
  .openapi('UpdateMeTotpRequest')

export const AuthorizationCodeSchema = z
  .string()
  .max(2048)
  .openapi({ description: 'プロバイダーが発行した認可コード。', example: 'a1b2c3d4e5' })
  .openapi('AuthorizationCode')

export const OauthStateSchema = z
  .string()
  .max(128)
  .openapi({
    description: '認可リクエストの `state`（CSRF 対策の 256bit の乱数）。',
    example: '6a1f3c0e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a',
  })
  .openapi('OauthState')

export const PkceVerifierSchema = z
  .string()
  .max(128)
  .openapi({
    description:
      'PKCE の verifier（256bit の乱数。RFC 7636 では 128 文字まで）。認可リクエストでプロバイダーに渡すのは、その SHA-256 ハッシュだけ。',
    example: '2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a',
  })
  .openapi('PkceVerifier')

export const JwkSchema = z
  .object({
    kty: z.literal('OKP').openapi({ description: '鍵の種類' }),
    crv: z.literal('Ed25519').openapi({ description: '曲線' }),
    x: z.string().openapi({ description: '公開鍵（base64url）' }),
    kid: z.string().openapi({ description: '鍵の ID。JWT のヘッダーの `kid` と照合する' }),
    use: z.literal('sig').openapi({ description: '用途（署名）' }),
    alg: z.literal('EdDSA').openapi({ description: '署名アルゴリズム' }),
  })
  .readonly()
  .openapi({
    required: ['kty', 'crv', 'x', 'kid', 'use', 'alg'],
    description: '署名を検証する公開鍵（RFC 8037 の OKP 鍵）。',
    example: {
      kty: 'OKP',
      crv: 'Ed25519',
      x: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
      kid: 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
      use: 'sig',
      alg: 'EdDSA',
    },
  })
  .openapi('Jwk')

export const JwkListSchema = z
  .array(JwkSchema)
  .readonly()
  .openapi({ description: '公開鍵の一覧。' })
  .openapi('JwkList')

export const JwksSchema = z
  .object({ keys: JwkListSchema.openapi({ description: '公開鍵' }) })
  .readonly()
  .openapi({
    required: ['keys'],
    description:
      '公開鍵のセット（RFC 7517 の JWK Set）。鍵を入れ替えている間は、古い鍵と新しい鍵の両方を持つ。',
  })
  .openapi('Jwks')

const SecondFactorTokenCookieParamsSchema = SecondFactorTokenSchema.openapi({
  param: {
    name: '__Host-second_factor_token',
    in: 'cookie',
    required: false,
    description: '2 段階目のトークン（`HttpOnly`・`Secure`・`SameSite=Strict`・10 分）',
    schema: { $ref: '#/components/schemas/SecondFactorToken' },
    explode: false,
  },
}).exactOptional()

const RefreshTokenCookieParamsSchema = RefreshTokenSchema.openapi({
  param: {
    name: '__Host-refresh_token',
    in: 'cookie',
    required: false,
    description: 'リフレッシュトークン（`HttpOnly`・`Secure`・`SameSite=Strict`）',
    schema: { $ref: '#/components/schemas/RefreshToken' },
    explode: false,
  },
}).exactOptional()

const OauthCookiesExpectedStateParamsSchema = OauthStateSchema.openapi({
  param: {
    name: '__Host-oauth_state',
    in: 'cookie',
    required: false,
    description: '認可リクエストの `state`',
    schema: { $ref: '#/components/schemas/OauthState' },
    explode: false,
  },
}).exactOptional()

const OauthCookiesVerifierParamsSchema = PkceVerifierSchema.openapi({
  param: {
    name: '__Host-oauth_verifier',
    in: 'cookie',
    required: false,
    description: 'PKCE の verifier',
    schema: { $ref: '#/components/schemas/PkceVerifier' },
    explode: false,
  },
}).exactOptional()

const SessionCookieAuthSecurityScheme = {
  type: 'apiKey',
  in: 'cookie',
  name: '__Host-access_token',
  description:
    '`__Host-access_token` Cookie のアクセストークンで認証する。EdDSA で署名した JWT（`typ: at+jwt`）\nで、有効期限は 5 分（`HttpOnly`・`Secure`・`SameSite=Strict`）。ブラウザが自動で送り、\nJavaScript からは読めない。\n\n無い、または期限が切れているときは、サーバーが `__Host-refresh_token` Cookie のリフレッシュ\nトークンから新しいものを発行し、2 つの Cookie を付け直してリクエストを続ける。クライアントが\n自分でトークンを更新することはない。どちらも `src/api/middleware` の `auth` ミドルウェアが行う。\n公開の操作は `@useAuth(NoAuth)` で認証を外す。',
} as const

export const postEmailVerificationsRoute = createRoute({
  method: 'post',
  path: '/email-verifications',
  tags: ['email-verifications'],
  description:
    '登録を始める。アドレスにリンクをメールで送る。リンクを開けることがアドレスの確認になり、\n`POST /api/users` がリンクのトークンで登録を終える（24 時間）。\n\n応答はいつも 202 で、何かを調べる前に返す。応答の内容からも、かかった時間からも、その\nアドレスが登録済みかどうかは分からない。登録済みのアドレスには、そのことを知らせるメール\n（リンク無し）を送る。同じ宛先へ送るのは 1 分に 5 通まで。',
  operationId: 'createEmailVerification',
  request: {
    body: {
      content: { 'application/json': { schema: CreateEmailVerificationRequestSchema } },
      required: true,
    },
  },
  responses: {
    202: {
      description:
        '202 Accepted。本文は無い。リクエストは受け付けた。それで始まること（メールの送信）は、応答の\n後に行う。',
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: '1 人のための応答なので、キャッシュさせない' }),
      }),
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const postUsersRoute = createRoute({
  method: 'post',
  path: '/users',
  tags: ['users'],
  description:
    'メールのリンクのトークンで登録を終え、同時にログインする（アクセストークンとリフレッシュ\nトークンの Cookie を付ける）。名前とパスワードは、メールを開いた人がここで決める。ほかの人が\n先に決めたパスワードでアカウントが作られることはない。',
  operationId: 'createUser',
  request: {
    body: { content: { 'application/json': { schema: CreateUserRequestSchema } }, required: true },
  },
  responses: {
    201: {
      description:
        '201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと\nリフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で\n渡す。',
      content: { 'application/json': { schema: UserSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの Cookie を付ける応答なので、キャッシュさせない' }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    409: {
      description: '409 Conflict（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: ConflictProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const postPasswordResetsRoute = createRoute({
  method: 'post',
  path: '/password-resets',
  tags: ['password-resets'],
  description:
    'パスワードの再設定を頼む。そのアドレスにパスワードでログインするアカウントがあれば、リンクを\nメールで送る。`PUT /api/password` がリンクのトークンで新しいパスワードを設定する（30 分）。\n\n応答はいつも 202 で、何かを調べる前に返す。応答の内容からも、かかった時間からも、その\nアドレスが登録済みかどうかは分からない。同じ宛先へ送るのは 1 分に 5 通まで。',
  operationId: 'createPasswordReset',
  request: {
    body: {
      content: { 'application/json': { schema: CreatePasswordResetRequestSchema } },
      required: true,
    },
  },
  responses: {
    202: {
      description:
        '202 Accepted。本文は無い。リクエストは受け付けた。それで始まること（メールの送信）は、応答の\n後に行う。',
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: '1 人のための応答なので、キャッシュさせない' }),
      }),
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const putPasswordRoute = createRoute({
  method: 'put',
  path: '/password',
  tags: ['password'],
  description:
    'メールのリンクのトークンで新しいパスワードを設定する。リンクが使えるのは 1 回だけ。その\nユーザーのログインはすべて終わり、誰もログインしていない状態になる。次のログインでは新しい\nパスワードを使い、2 段階認証が有効なら 2 段階目も通る必要がある。',
  operationId: 'updatePassword',
  request: {
    body: {
      content: { 'application/json': { schema: UpdatePasswordRequestSchema } },
      required: true,
    },
  },
  responses: {
    204: { description: '204 No Content。本文は無い。' },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const postSessionRoute = createRoute({
  method: 'post',
  path: '/session',
  tags: ['session'],
  description:
    'メールアドレスとパスワードでログインする（アクセストークンとリフレッシュトークンの Cookie を\n付ける）。ユーザーが 2 段階認証を有効にしていれば、応答は 202 になり、\n`POST /api/session/second-factor` がログインを終える。同じアドレスへの試行は 1 分に 10 回までで、\n登録されていないアドレスも同じように数える（429）。',
  operationId: 'createSession',
  request: {
    body: {
      content: { 'application/json': { schema: CreateSessionRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description:
        '201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと\nリフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で\n渡す。',
      content: { 'application/json': { schema: UserSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの Cookie を付ける応答なので、キャッシュさせない' }),
      }),
    },
    202: {
      description:
        '202 Accepted。ログインの 1 段階目は通ったが、ユーザーは 2 段階認証を有効にしている。ログインの\nCookie はまだ付けない。2 段階目のトークンを HttpOnly の Cookie（`__Host-second_factor_token`、\n10 分）で渡し、`POST /api/session/second-factor` がそれを使ってログインを終える。',
      content: { 'application/json': { schema: SecondFactorChallengeSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({
            description: '2 段階目のトークンの Cookie を付ける応答なので、キャッシュさせない',
          }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    429: {
      description:
        '429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が\nロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が\n`Retry-After` ヘッダーに入れる。',
      content: { 'application/problem+json': { schema: TooManyRequestsProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const deleteSessionRoute = createRoute({
  method: 'delete',
  path: '/session',
  tags: ['session'],
  description:
    'ログアウトする（リフレッシュトークンのログインを終わらせ、Cookie を消す）。ログインしていなくても成功する。',
  operationId: 'deleteSession',
  request: { cookies: z.object({ '__Host-refresh_token': RefreshTokenCookieParamsSchema }) },
  responses: {
    204: { description: '204 No Content。本文は無い。' },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const postSessionSecondFactorRoute = createRoute({
  method: 'post',
  path: '/session/second-factor',
  tags: ['session'],
  description:
    'ログインの 2 段階目。認証アプリのコードかリカバリーコードを、1 段階目が付けた 2 段階目の\nトークンの Cookie と一緒に送る（アクセストークンとリフレッシュトークンの Cookie を付ける）。\nコードが使えるのは 1 回だけ。15 分のうちに 5 回間違えると、そのユーザーの 2 段階目を\nロックする（429）。',
  operationId: 'createSessionSecondFactor',
  request: {
    cookies: z.object({ '__Host-second_factor_token': SecondFactorTokenCookieParamsSchema }),
    body: {
      content: { 'application/json': { schema: CreateSessionSecondFactorRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description:
        '201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと\nリフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で\n渡す。',
      content: { 'application/json': { schema: UserSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの Cookie を付ける応答なので、キャッシュさせない' }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    429: {
      description:
        '429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が\nロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が\n`Retry-After` ヘッダーに入れる。',
      content: { 'application/problem+json': { schema: TooManyRequestsProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const getMeRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['me'],
  description: 'ログイン中のユーザーを返す。',
  operationId: 'readMe',
  responses: {
    200: {
      description: '200 OK。ログイン中のユーザーを返す。',
      content: { 'application/json': { schema: UserSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: '1 人のユーザーのための応答なので、キャッシュさせない' }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const deleteMeRoute = createRoute({
  method: 'delete',
  path: '/me',
  tags: ['me'],
  description: '退会する（そのユーザーのすべてのログインを終わらせ、Cookie を消す）。',
  operationId: 'deleteMe',
  responses: {
    204: { description: '204 No Content。本文は無い。' },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const getMeDevicesRoute = createRoute({
  method: 'get',
  path: '/me/devices',
  tags: ['me'],
  description: 'ログイン中の端末の一覧を、最後に使った順に返す。期限の切れたログインは入らない。',
  operationId: 'readMeDevices',
  responses: {
    200: {
      description: '200 OK。ログイン中の端末の一覧を返す。',
      content: { 'application/json': { schema: DeviceListSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: '1 人のユーザーのための応答なので、キャッシュさせない' }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const deleteMeDevicesRoute = createRoute({
  method: 'delete',
  path: '/me/devices',
  tags: ['me'],
  description:
    'この端末を除く、すべての端末をログアウトさせる。ほかに端末が無くても成功する。ログアウトさせた\n端末は、アクセストークンの期限（最長 5 分）が来るとログインし直しになる。',
  operationId: 'deleteMeOtherDevices',
  responses: {
    204: { description: '204 No Content。本文は無い。' },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const deleteMeDevicesIdRoute = createRoute({
  method: 'delete',
  path: '/me/devices/{id}',
  tags: ['me'],
  description:
    '選んだ端末をログアウトさせる。ほかの人の端末や、もう無い端末の ID を送っても何も起きない\n（204）。ログアウトさせた端末は、アクセストークンの期限（最長 5 分）が来るとログインし直しになる。',
  operationId: 'deleteMeDevice',
  request: {
    params: z.object({
      id: DeviceIdSchema.openapi({
        param: {
          name: 'id',
          in: 'path',
          required: true,
          description: 'ログアウトさせる端末の ID',
          schema: { $ref: '#/components/schemas/DeviceId' },
        },
      }),
    }),
  },
  responses: {
    204: { description: '204 No Content。本文は無い。' },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const putMeTotpRoute = createRoute({
  method: 'put',
  path: '/me/totp',
  tags: ['me'],
  description:
    '認証アプリのコードで設定を確かめ（アプリが秘密を持っていることの証明になる）、2 段階認証を\n有効にする。応答はリカバリーコード。',
  operationId: 'updateMeTotp',
  request: {
    body: {
      content: { 'application/json': { schema: UpdateMeTotpRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description:
        '200 OK。リカバリーコードを返す。見せるのはこの 1 回だけで、サーバーはハッシュしか持たない。',
      content: { 'application/json': { schema: RecoveryCodesSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'コードを見せるのは 1 回だけなので、キャッシュさせない' }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    403: {
      description: '403 Forbidden（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: ForbiddenProblemSchema } },
    },
    409: {
      description: '409 Conflict（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: ConflictProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const postMeTotpRoute = createRoute({
  method: 'post',
  path: '/me/totp',
  tags: ['me'],
  description:
    '2 段階認証の設定を始める。認証アプリ（TOTP）に入れる秘密を発行する。`PUT /api/me/totp` が\nコードで設定を確かめるまで（10 分）、ログインは何も変わらない。もう一度始めると、秘密は\n新しいものに置き換わる。',
  operationId: 'createMeTotp',
  responses: {
    201: {
      description: '201 Created。設定の秘密を返す。',
      content: { 'application/json': { schema: TotpSetupSchema } },
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: '秘密を見せるのは 1 回だけなので、キャッシュさせない' }),
      }),
    },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    409: {
      description: '409 Conflict（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: ConflictProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const deleteMeTotpRoute = createRoute({
  method: 'delete',
  path: '/me/totp',
  tags: ['me'],
  description:
    '2 段階認証を無効にする。ログインしているだけでは足りず、認証アプリのコードかリカバリー\nコードが要る。15 分のうちに 5 回間違えるとロックする（429）。',
  operationId: 'deleteMeTotp',
  request: {
    headers: z.object({
      'Second-Factor-Code': SecondFactorCodeSchema.openapi({
        param: {
          name: 'Second-Factor-Code',
          in: 'header',
          required: true,
          description:
            '認証アプリのコード、またはリカバリーコード。DELETE には本文が無いので、ヘッダーで送る',
          schema: { $ref: '#/components/schemas/SecondFactorCode' },
        },
      }),
    }),
  },
  responses: {
    204: { description: '204 No Content。本文は無い。' },
    401: {
      description: '401 Unauthorized（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: UnauthorizedProblemSchema } },
    },
    403: {
      description: '403 Forbidden（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: ForbiddenProblemSchema } },
    },
    409: {
      description: '409 Conflict（`application/problem+json`）。',
      content: { 'application/problem+json': { schema: ConflictProblemSchema } },
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    429: {
      description:
        '429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が\nロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が\n`Retry-After` ヘッダーに入れる。',
      content: { 'application/problem+json': { schema: TooManyRequestsProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
} as const)

export const getOauthGithubRoute = createRoute({
  method: 'get',
  path: '/oauth/github',
  tags: ['oauth'],
  description:
    'GitHub ログインを始める。`state` と PKCE の verifier を Cookie に入れ、GitHub の認可画面へ\nリダイレクトする。',
  operationId: 'readOauthGithubAuthorization',
  responses: {
    302: {
      description:
        '別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。',
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの途中の応答なので、キャッシュさせない' }),
      }),
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const getOauthGithubCallbackRoute = createRoute({
  method: 'get',
  path: '/oauth/github/callback',
  tags: ['oauth'],
  description:
    'GitHub からのコールバック。`state` を確かめ、`code` をプロフィールに交換してログインする\n（アクセストークンとリフレッシュトークンの Cookie を付ける）。成功したら `/` へ、失敗したら\n`/?error=oauth` へリダイレクトする。ユーザーが 2 段階認証を有効にしていれば、代わりに\n2 段階目のトークンの Cookie を付け、`/second-factor` へリダイレクトする。',
  operationId: 'readOauthGithubCallback',
  request: {
    query: z.object({
      code: AuthorizationCodeSchema.openapi({
        param: {
          name: 'code',
          in: 'query',
          required: false,
          description: 'GitHub が発行した認可コード',
          schema: { $ref: '#/components/schemas/AuthorizationCode' },
          explode: false,
        },
      }).exactOptional(),
      state: OauthStateSchema.openapi({
        param: {
          name: 'state',
          in: 'query',
          required: false,
          description: '認可リクエストの `state`',
          schema: { $ref: '#/components/schemas/OauthState' },
          explode: false,
        },
      }).exactOptional(),
    }),
    cookies: z.object({
      '__Host-oauth_state': OauthCookiesExpectedStateParamsSchema,
      '__Host-oauth_verifier': OauthCookiesVerifierParamsSchema,
    }),
  },
  responses: {
    302: {
      description:
        '別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。',
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの途中の応答なので、キャッシュさせない' }),
      }),
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const getOauthGoogleRoute = createRoute({
  method: 'get',
  path: '/oauth/google',
  tags: ['oauth'],
  description:
    'Google ログインを始める。`state` と PKCE の verifier を Cookie に入れ、Google の認可画面へ\nリダイレクトする。',
  operationId: 'readOauthGoogleAuthorization',
  responses: {
    302: {
      description:
        '別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。',
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの途中の応答なので、キャッシュさせない' }),
      }),
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const getOauthGoogleCallbackRoute = createRoute({
  method: 'get',
  path: '/oauth/google/callback',
  tags: ['oauth'],
  description:
    'Google からのコールバック。`state` を確かめ、`code` をプロフィールに交換してログインする\n（アクセストークンとリフレッシュトークンの Cookie を付ける）。成功したら `/` へ、失敗したら\n`/?error=oauth` へリダイレクトする。ユーザーが 2 段階認証を有効にしていれば、代わりに\n2 段階目のトークンの Cookie を付け、`/second-factor` へリダイレクトする。',
  operationId: 'readOauthGoogleCallback',
  request: {
    query: z.object({
      code: AuthorizationCodeSchema.openapi({
        param: {
          name: 'code',
          in: 'query',
          required: false,
          description: 'Google が発行した認可コード',
          schema: { $ref: '#/components/schemas/AuthorizationCode' },
          explode: false,
        },
      }).exactOptional(),
      state: OauthStateSchema.openapi({
        param: {
          name: 'state',
          in: 'query',
          required: false,
          description: '認可リクエストの `state`',
          schema: { $ref: '#/components/schemas/OauthState' },
          explode: false,
        },
      }).exactOptional(),
    }),
    cookies: z.object({
      '__Host-oauth_state': OauthCookiesExpectedStateParamsSchema,
      '__Host-oauth_verifier': OauthCookiesVerifierParamsSchema,
    }),
  },
  responses: {
    302: {
      description:
        '別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。',
      headers: z.object({
        'Cache-Control': z
          .literal('no-store')
          .openapi({ description: 'ログインの途中の応答なので、キャッシュさせない' }),
      }),
    },
    422: {
      description: '422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。',
      content: { 'application/problem+json': { schema: ValidationProblemSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)

export const getWellKnownJwksJsonRoute = createRoute({
  method: 'get',
  path: '/.well-known/jwks.json',
  tags: ['jwks'],
  description: 'アクセストークンとリフレッシュトークンの署名を検証する公開鍵を返す。',
  operationId: 'readJwks',
  responses: {
    200: {
      description: '200 OK。公開鍵のセットを返す。',
      content: { 'application/json': { schema: JwksSchema } },
    },
    500: {
      description: '500 Internal Server Error（`application/problem+json`）。app.onError が返す。',
      content: { 'application/problem+json': { schema: InternalServerProblemSchema } },
    },
  },
  security: [{}],
} as const)
