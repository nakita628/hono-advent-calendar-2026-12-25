import "@typespec/http";
import "@typespec/openapi";

using Http;
using OpenAPI;

@service(#{ title: "zod-openapi-hono-auth-effect API" })
@info(#{ version: "1.0.0" })
@useAuth(SessionCookieAuth)
namespace Api;

/** ユーザー ID（サーバーが発行する cuid2）。 */
@format("cuid2")
@extension("x-brand", "UserId")
@example("tz4a98xxat96iws9zmbrgj3a")
scalar UserId extends string;

/** ログイン中の端末の ID（サーバーが発行する cuid2）。 */
@format("cuid2")
@extension("x-error-message", "端末 ID の形式が正しくありません")
@extension("x-brand", "DeviceId")
@example("rf9a2b3c4d5e6f7g8h9i0j1k")
scalar DeviceId extends string;

/** メールアドレス（RFC の形式、254 文字以内）。zod が前後の空白を除き、小文字にする。 */
@format("email")
@maxLength(254)
@extension("x-error-message", "メールアドレスの形式が正しくありません")
@extension(
  "x-maxLength-message",
  "メールアドレスは254文字以内で入力してください"
)
@extension("x-trim", true)
@extension("x-toLowerCase", true)
@extension("x-brand", "Email")
@example("taro@example.com")
scalar email extends string;

/** 表示名。 */
@extension("x-brand", "UserName")
@example("Taro Yamada")
scalar UserName extends string;

/** 登録時の表示名（1〜50 文字。zod が前後の空白を除く）。 */
@minLength(1)
@maxLength(50)
@extension("x-trim", true)
@extension("x-error-message", "名前は文字列で入力してください")
@extension("x-minLength-message", "名前を入力してください")
@extension("x-maxLength-message", "名前は50文字以内で入力してください")
@extension("x-brand", "NewUserName")
@example("Taro Yamada")
scalar NewUserName extends string;

/**
 * bcrypt は先頭の 72 バイトだけを読み、残りを黙って捨てる。OpenAPI の `maxLength` は文字数を
 * 数えるので、UTF-8 のバイト数は zod の refine（hono-takibi の `x-refine`）で確かめる。文字列から
 * 作った Blob の大きさが、UTF-8 のバイト数になる。
 */
const passwordMaxBytes = ".refine((value) => new Blob([value]).size <= 72, { error: 'パスワードは72バイト以内で入力してください' })";

/** ログイン時の平文のパスワード（72 文字以内、かつ UTF-8 で 72 バイト以内）。 */
@minLength(1)
@maxLength(72)
@extension("x-error-message", "パスワードは文字列で入力してください")
@extension("x-minLength-message", "パスワードを入力してください")
@extension("x-maxLength-message", "パスワードは72文字以内で入力してください")
@extension("x-refine", passwordMaxBytes)
@extension("x-brand", "Password")
@example("correct-horse-battery-staple")
scalar Password extends string;

/** 登録時の平文のパスワード（8〜72 文字、かつ UTF-8 で 72 バイト以内。bcrypt が先頭の 72 バイトしか読まないため）。 */
@minLength(8)
@maxLength(72)
@extension("x-error-message", "パスワードは文字列で入力してください")
@extension("x-minLength-message", "パスワードは8文字以上で入力してください")
@extension("x-maxLength-message", "パスワードは72文字以内で入力してください")
@extension("x-refine", passwordMaxBytes)
@extension("x-brand", "NewPassword")
@example("correct-horse-battery-staple")
scalar NewPassword extends string;

/**
 * 登録のメールのリンクに入れるトークン（256bit の乱数を 16 進で表したもの）。これを持っている人は
 * そのアドレスのメールを読める人なので、アドレスの確認になる。サーバーが保存するのは SHA-256
 * ハッシュだけ。
 */
@maxLength(64)
@extension("x-brand", "EmailVerificationToken")
@example("3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b")
scalar EmailVerificationToken extends string;

/**
 * パスワード再設定のメールのリンクに入れるトークン（256bit の乱数を 16 進で表したもの）。使えるのは
 * 1 回だけで、有効期限は 30 分。サーバーが保存するのは SHA-256 ハッシュだけ。
 */
@maxLength(64)
@extension("x-brand", "PasswordResetToken")
@example("9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b")
scalar PasswordResetToken extends string;

/**
 * リフレッシュトークン: EdDSA で署名した JWT（`typ: rt+jwt`）。1 回のログイン（`sid`）と、その
 * ログインの中の 1 つのトークン（`jti`）を指す。HttpOnly の Cookie でだけ運ばれる。`typ` と
 * `aud` がアクセストークンと違うので、互いの代わりにはならない。
 */
@maxLength(2048)
@extension("x-brand", "RefreshToken")
@example("eyJhbGciOiJFZERTQSIsInR5cCI6InJ0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl")
scalar RefreshToken extends string;

/**
 * 2 段階目のトークン: EdDSA で署名した JWT（`typ: 2fa+jwt`）。ログインの 1 段階目（パスワード・
 * GitHub・Google）を通り、2 段階目を待っていることを表す。有効期限は 10 分で、HttpOnly の Cookie で
 * だけ運ばれる。これだけではログインにならない。`typ` と `aud` がほかのトークンと違う。
 */
@maxLength(2048)
@extension("x-brand", "SecondFactorToken")
@example("eyJhbGciOiJFZERTQSIsInR5cCI6IjJmYStqd3QiLCJraWQiOiIxIn0.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl")
scalar SecondFactorToken extends string;

/** 認証アプリのコード（RFC 6238 の TOTP。30 秒ごとに変わる 6 桁の数字。zod が前後の空白を除く）。 */
@pattern("^[0-9]{6}$")
@maxLength(6)
@extension("x-trim", true)
@extension("x-pattern-message", "6桁のコードを入力してください")
@extension("x-brand", "TotpCode")
@example("492039")
scalar TotpCode extends string;

/**
 * 2 段階目を通すもの: 認証アプリのコード（6 桁の数字）か、リカバリーコード（4 文字 × 4 組）。
 * zod が前後の空白を除き、大文字にする。
 */
@pattern("^([0-9]{6}|[A-Z2-7]{4}(-[A-Z2-7]{4}){3})$")
@maxLength(19)
@extension("x-trim", true)
@extension("x-toUpperCase", true)
@extension(
  "x-pattern-message",
  "6桁のコード、またはリカバリーコードを入力してください"
)
@extension("x-brand", "SecondFactorCode")
@example("492039")
scalar SecondFactorCode extends string;

/** 認証アプリがコードを作るもとになる秘密（160bit の乱数を base32 で表したもの）。設定の途中で 1 回だけ見せる。 */
@example("JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP")
scalar TotpSecret extends string;

/** 秘密を鍵 URI（`otpauth://totp/...`）にしたもの。認証アプリは QR コードからこれを読む。 */
@example("otpauth://totp/zod-openapi-hono-auth-effect:taro%40example.com?issuer=zod-openapi-hono-auth-effect&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30")
scalar TotpUri extends string;

/** リカバリーコード: 認証アプリのコードの代わりに、1 回だけログインできる（80bit の乱数を base32 で表したもの）。 */
@example("JBSW-Y3DP-EHPK-3PXP")
scalar RecoveryCode extends string;

/** 認可リクエストの `state`（CSRF 対策の 256bit の乱数）。 */
@maxLength(128)
@extension("x-brand", "OauthState")
@example("6a1f3c0e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a")
scalar OauthState extends string;

/** PKCE の verifier（256bit の乱数。RFC 7636 では 128 文字まで）。認可リクエストでプロバイダーに渡すのは、その SHA-256 ハッシュだけ。 */
@maxLength(128)
@extension("x-brand", "PkceVerifier")
@example("2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a")
scalar PkceVerifier extends string;

/** プロバイダーが発行した認可コード。 */
@maxLength(2048)
@extension("x-brand", "AuthorizationCode")
@example("a1b2c3d4e5")
scalar AuthorizationCode extends string;

/**
 * `__Host-access_token` Cookie のアクセストークンで認証する。EdDSA で署名した JWT（`typ: at+jwt`）
 * で、有効期限は 5 分（`HttpOnly`・`Secure`・`SameSite=Strict`）。ブラウザが自動で送り、
 * JavaScript からは読めない。
 *
 * 無い、または期限が切れているときは、サーバーが `__Host-refresh_token` Cookie のリフレッシュ
 * トークンから新しいものを発行し、2 つの Cookie を付け直してリクエストを続ける。クライアントが
 * 自分でトークンを更新することはない。どちらも `src/api/middleware` の `auth` ミドルウェアが行う。
 * 公開の操作は `@useAuth(NoAuth)` で認証を外す。
 */
model SessionCookieAuth is ApiKeyAuth<
  ApiKeyLocation.cookie,
  "__Host-access_token"
>;

/** リフレッシュトークンの Cookie。 */
model RefreshTokenCookie {
  /** リフレッシュトークン（`HttpOnly`・`Secure`・`SameSite=Strict`） */
  @cookie("__Host-refresh_token") refreshToken?: RefreshToken;
}

/** 2 段階目のトークンの Cookie。 */
#suppress "typespeclint/property-required" "Cookie の有効期限は 10 分。これが無い 2 段階目は形の崩れたリクエストではなく、最初からやり直すログイン。422 ではなく 401 にする。"
model SecondFactorTokenCookie {
  /** 2 段階目のトークン（`HttpOnly`・`Secure`・`SameSite=Strict`・10 分） */
  @cookie("__Host-second_factor_token") secondFactorToken?: SecondFactorToken;
}

/** 認可リクエストをコールバックまで覚えておく Cookie（`HttpOnly`・`Secure`・`SameSite=Lax`・10 分）。 */
#suppress "typespeclint/property-required" "Cookie の有効期限は 10 分。これが無いコールバックは形の崩れたリクエストではない。422 ではなく、`/?error=oauth` を付けてページに戻す。"
model OauthCookies {
  /** 認可リクエストの `state` */
  @cookie("__Host-oauth_state") expectedState?: OauthState;

  /** PKCE の verifier */
  @cookie("__Host-oauth_verifier") verifier?: PkceVerifier;
}

/** ログイン中のユーザー。 */
@example(#{
  id: "tz4a98xxat96iws9zmbrgj3a",
  name: "Taro Yamada",
  email: "taro@example.com",
  totpEnabled: false,
})
model User {
  /** ユーザー ID */
  id: UserId;

  /** 表示名 */
  name: UserName;

  /** メールアドレス */
  email: email;

  /** 2 段階認証が有効か（有効なら、ログインに認証アプリのコードも要る） */
  totpEnabled: boolean;
}

/**
 * 200 OK。ログイン中のユーザーを返す。1 人のユーザーのための応答なので、キャッシュさせない
 * （`Cache-Control: no-store`）。
 */
model UserResponse {
  @statusCode statusCode: 200;
  @body body: User;
}

/**
 * 201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと
 * リフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で
 * 渡す。ログインの Cookie を付ける応答なので、キャッシュさせない（`Cache-Control: no-store`）。
 */
model UserCreatedResponse {
  @statusCode statusCode: 201;
  @body body: User;
}

/**
 * 202 Accepted。本文は無い。リクエストは受け付けた。それで始まること（メールの送信）は、応答の
 * 後に行う。
 */
model AcceptedResponse {
  @statusCode statusCode: 202;
}

/** 204 No Content。本文は無い。 */
model NoContentResponse {
  @statusCode statusCode: 204;
}

/** データベースの日時を、応答の文字列（ISO 8601）にする。 */
const dateTimeTransform = "z.date().transform((date) => date.toISOString())";

/**
 * ログイン中の端末。ログイン 1 回を 1 台と数えるので、同じ機械でもブラウザが違えば別の端末になる。
 */
@example(#{
  id: "rf9a2b3c4d5e6f7g8h9i0j1k",
  name: "Chrome（macOS）",
  createdAt: utcDateTime.fromISO("2026-12-01T00:00:00.000Z"),
  lastUsedAt: utcDateTime.fromISO("2026-12-02T00:00:00.000Z"),
  current: true,
})
model Device {
  /** 端末 ID */
  id: DeviceId;

  /** ブラウザと OS の名前（User-Agent から作る。分からなければ「不明な端末」） */
  name: string;

  /** ログインした日時（ISO 8601） */
  @extension("x-transform", dateTimeTransform)
  createdAt: utcDateTime;

  /** 最後に使った日時（ISO 8601） */
  @extension("x-transform", dateTimeTransform)
  lastUsedAt: utcDateTime;

  /** この端末か */
  current: boolean;
}

/** ログイン中の端末の一覧（最後に使った順）。 */
model DeviceList is Array<Device>;

/**
 * 200 OK。ログイン中の端末の一覧を返す。1 人のユーザーのための応答なので、キャッシュさせない
 * （`Cache-Control: no-store`）。
 */
model DeviceListResponse {
  @statusCode statusCode: 200;
  @body body: DeviceList;
}

/** 登録を始める入力。 */
@example(#{ email: "taro@example.com" })
model CreateEmailVerificationRequest {
  /** 登録するメールアドレス。リンクはここに届く */
  email: email;
}

/** 登録を終える入力。メールアドレスは無い。リンクを送った先のアドレスで登録する。 */
@example(#{
  token: "3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b",
  name: "Taro Yamada",
  password: "correct-horse-battery-staple",
})
model CreateUserRequest {
  /** メールのリンクのトークン */
  token: EmailVerificationToken;

  /** 表示名（zod が前後の空白を除く） */
  name: NewUserName;

  /** パスワード */
  password: NewPassword;
}

/** パスワードの再設定を頼む入力。 */
@example(#{ email: "taro@example.com" })
model CreatePasswordResetRequest {
  /** アカウントのメールアドレス。リンクはここに届く */
  email: email;
}

/** 新しいパスワードを設定する入力。 */
@example(#{
  token: "9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b",
  password: "correct-horse-battery-staple",
})
model UpdatePasswordRequest {
  /** メールのリンクのトークン */
  token: PasswordResetToken;

  /** 新しいパスワード */
  password: NewPassword;
}

/** ログインの入力。 */
@example(#{
  email: "taro@example.com",
  password: "correct-horse-battery-staple",
})
model CreateSessionRequest {
  /** メールアドレス */
  email: email;

  /** パスワード */
  password: Password;
}

/** 1 段階目を通ったログインに、まだ残っていること。 */
@example(#{ secondFactor: "totp" })
model SecondFactorChallenge {
  /** 2 段階目: 認証アプリのコード（またはリカバリーコード） */
  secondFactor: "totp";
}

/**
 * 202 Accepted。ログインの 1 段階目は通ったが、ユーザーは 2 段階認証を有効にしている。ログインの
 * Cookie はまだ付けない。2 段階目のトークンを HttpOnly の Cookie（`__Host-second_factor_token`、
 * 10 分）で渡し、`POST /api/session/second-factor` がそれを使ってログインを終える。
 * キャッシュさせない（`Cache-Control: no-store`）。
 */
model SecondFactorRequiredResponse {
  @statusCode statusCode: 202;
  @body body: SecondFactorChallenge;
}

/** ログインの 2 段階目の入力。 */
@example(#{ code: "492039" })
model CreateSessionSecondFactorRequest {
  /** 認証アプリのコード、またはリカバリーコード */
  code: SecondFactorCode;
}

/** 2 段階認証の設定で、認証アプリに入れる秘密。 */
@example(#{
  secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  uri: "otpauth://totp/zod-openapi-hono-auth-effect:taro%40example.com?issuer=zod-openapi-hono-auth-effect&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30",
})
model TotpSetup {
  /** 秘密。認証アプリに手で入力するときに使う */
  secret: TotpSecret;

  /** 秘密の鍵 URI。QR コードにして見せる */
  uri: TotpUri;
}

/**
 * 201 Created。設定の秘密を返す。見せるのは 1 回だけなので、キャッシュさせない
 * （`Cache-Control: no-store`）。
 */
model TotpSetupCreatedResponse {
  @statusCode statusCode: 201;
  @body body: TotpSetup;
}

/** 2 段階認証の設定を確かめる入力。 */
@example(#{ code: "492039" })
model UpdateMeTotpRequest {
  /** 設定したばかりの認証アプリのコード */
  code: TotpCode;
}

/** リカバリーコードの一覧。 */
model RecoveryCodeList is Array<RecoveryCode>;

/** 2 段階認証を有効にしたばかりのユーザーのリカバリーコード。 */
@example(#{ recoveryCodes: #["JBSW-Y3DP-EHPK-3PXP", "KRSX-G5BA-ONSW-G4TF"] })
model RecoveryCodes {
  /** 10 個のコード。それぞれ、認証アプリのコードの代わりに 1 回だけログインできる */
  recoveryCodes: RecoveryCodeList;
}

/**
 * 200 OK。リカバリーコードを返す。見せるのはこの 1 回だけで、サーバーはハッシュしか持たない。
 * キャッシュさせない（`Cache-Control: no-store`）。
 */
model RecoveryCodesResponse {
  @statusCode statusCode: 200;
  @body body: RecoveryCodes;
}

/** 認証に失敗した、またはログインしていないときの problem details（RFC 9457）。 */
@example(#{
  type: "/problems/unauthorized",
  title: "Unauthorized",
  status: 401,
  detail: "ログインしていません。",
  instance: "/api/me",
})
model UnauthorizedProblem {
  /** 問題の種類の識別子（相対 URI 参照） */
  type: "/problems/unauthorized";

  /** 問題の種類の短い要約 */
  title: "Unauthorized";

  /** HTTP のステータスコード（RFC 9457 に従って本文にも入れる） */
  status: 401;

  /** 今回の問題の説明 */
  detail: string;

  /** 今回の問題の URI 参照（リクエストのパス） */
  instance: string;
}

/** 401 Unauthorized（`application/problem+json`）。 */
@error
model UnauthorizedProblemResponse {
  @statusCode statusCode: 401;
  @header contentType: "application/problem+json";
  @body body: UnauthorizedProblem;
}

/** ログイン中だが、コードが正しくないときの problem details（RFC 9457）。 */
@example(#{
  type: "/problems/forbidden",
  title: "Forbidden",
  status: 403,
  detail: "コードが違います。",
  instance: "/api/me/totp",
})
model ForbiddenProblem {
  /** 問題の種類の識別子（相対 URI 参照） */
  type: "/problems/forbidden";

  /** 問題の種類の短い要約 */
  title: "Forbidden";

  /** HTTP のステータスコード（RFC 9457 に従って本文にも入れる） */
  status: 403;

  /** 今回の問題の説明 */
  detail: string;

  /** 今回の問題の URI 参照（リクエストのパス） */
  instance: string;
}

/** 403 Forbidden（`application/problem+json`）。 */
@error
model ForbiddenProblemResponse {
  @statusCode statusCode: 403;
  @header contentType: "application/problem+json";
  @body body: ForbiddenProblem;
}

/** いまの状態に合わないリクエストに対する problem details（RFC 9457）。 */
@example(#{
  type: "/problems/conflict",
  title: "Conflict",
  status: 409,
  detail: "このメールアドレスはすでに登録されています。",
  instance: "/api/users",
})
model ConflictProblem {
  /** 問題の種類の識別子（相対 URI 参照） */
  type: "/problems/conflict";

  /** 問題の種類の短い要約 */
  title: "Conflict";

  /** HTTP のステータスコード（RFC 9457 に従って本文にも入れる） */
  status: 409;

  /** 今回の問題の説明 */
  detail: string;

  /** 今回の問題の URI 参照（リクエストのパス） */
  instance: string;
}

/** 409 Conflict（`application/problem+json`）。 */
@error
model ConflictProblemResponse {
  @statusCode statusCode: 409;
  @header contentType: "application/problem+json";
  @body body: ConflictProblem;
}

/** 検証に通らなかった項目。 */
@example(#{ field: "email", message: "メールアドレスの形式が正しくありません" })
model ValidationIssue {
  /** 問題のある項目のパス */
  field: string;

  /** 何が問題か */
  message: string;
}

/** 検証に通らなかった項目の一覧。 */
model ValidationIssueList is Array<ValidationIssue>;

/** 検証に通らなかったリクエストの problem details（RFC 9457）。 */
@example(#{
  type: "/problems/validation-failed",
  title: "Validation Failed",
  status: 422,
  detail: "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  instance: "/api/users",
  errors: #[
    #{ field: "email", message: "メールアドレスの形式が正しくありません" }
  ],
})
model ValidationProblem {
  /** 問題の種類の識別子（相対 URI 参照） */
  type: "/problems/validation-failed";

  /** 問題の種類の短い要約 */
  title: "Validation Failed";

  /** HTTP のステータスコード（RFC 9457 に従って本文にも入れる） */
  status: 422;

  /** 今回の問題の説明 */
  detail: string;

  /** 今回の問題の URI 参照（リクエストのパス） */
  instance: string;

  /** 問題のある項目 */
  errors: ValidationIssueList;
}

/** 422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。 */
@error
model ValidationProblemResponse {
  @statusCode statusCode: 422;
  @header contentType: "application/problem+json";
  @body body: ValidationProblem;
}

/** 試行が多すぎるときの problem details（RFC 9457）。 */
@example(#{
  type: "/problems/too-many-requests",
  title: "Too Many Requests",
  status: 429,
  detail: "コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。",
  instance: "/api/session/second-factor",
})
model TooManyRequestsProblem {
  /** 問題の種類の識別子（相対 URI 参照） */
  type: "/problems/too-many-requests";

  /** 問題の種類の短い要約 */
  title: "Too Many Requests";

  /** HTTP のステータスコード（RFC 9457 に従って本文にも入れる） */
  status: 429;

  /** 今回の問題の説明 */
  detail: string;

  /** 今回の問題の URI 参照（リクエストのパス） */
  instance: string;
}

/**
 * 429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が
 * ロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が
 * `Retry-After` ヘッダーに入れる。
 */
@error
model TooManyRequestsProblemResponse {
  @statusCode statusCode: 429;
  @header contentType: "application/problem+json";
  @body body: TooManyRequestsProblem;
}

/** サーバーの想定外の失敗に対する problem details（RFC 9457）。 */
@example(#{
  type: "/problems/internal-server-error",
  title: "Internal Server Error",
  status: 500,
  detail: "予期しないエラーが発生しました。",
  instance: "/api/me",
})
model InternalServerProblem {
  /** 問題の種類の識別子（相対 URI 参照） */
  type: "/problems/internal-server-error";

  /** 問題の種類の短い要約 */
  title: "Internal Server Error";

  /** HTTP のステータスコード（RFC 9457 に従って本文にも入れる） */
  status: 500;

  /** 今回の問題の説明 */
  detail: string;

  /** 今回の問題の URI 参照（リクエストのパス） */
  instance: string;
}

/** 500 Internal Server Error（`application/problem+json`）。app.onError が返す。 */
@error
model InternalServerProblemResponse {
  @statusCode statusCode: 500;
  @header contentType: "application/problem+json";
  @body body: InternalServerProblem;
}

/** 別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。 */
model FoundResponse {
  @statusCode statusCode: 302;
}

/** 署名を検証する公開鍵（RFC 8037 の OKP 鍵）。 */
@example(#{
  kty: "OKP",
  crv: "Ed25519",
  x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
  kid: "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs",
  use: "sig",
  alg: "EdDSA",
})
model Jwk {
  /** 鍵の種類 */
  kty: "OKP";

  /** 曲線 */
  crv: "Ed25519";

  /** 公開鍵（base64url） */
  x: string;

  /** 鍵の ID。JWT のヘッダーの `kid` と照合する */
  kid: string;

  /** 用途（署名） */
  use: "sig";

  /** 署名アルゴリズム */
  alg: "EdDSA";
}

/** 公開鍵の一覧。 */
model JwkList is Array<Jwk>;

/** 公開鍵のセット（RFC 7517 の JWK Set）。鍵を入れ替えている間は、古い鍵と新しい鍵の両方を持つ。 */
@example(#{
  keys: #[
    #{
      kty: "OKP",
      crv: "Ed25519",
      x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
      kid: "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs",
      use: "sig",
      alg: "EdDSA",
    }
  ],
})
model Jwks {
  /** 公開鍵 */
  keys: JwkList;
}

/** 200 OK。公開鍵のセットを返す。 */
model JwksResponse {
  @statusCode statusCode: 200;
  @body body: Jwks;
}

@route("/email-verifications")
@tag("email-verifications")
namespace EmailVerifications {
  /**
   * 登録を始める。アドレスにリンクをメールで送る。リンクを開けることがアドレスの確認になり、
   * `POST /api/users` がリンクのトークンで登録を終える（24 時間）。
   *
   * 応答はいつも 202 で、何かを調べる前に返す。応答の内容からも、かかった時間からも、その
   * アドレスが登録済みかどうかは分からない。登録済みのアドレスには、そのことを知らせるメール
   * （リンク無し）を送る。同じ宛先へ送るのは 1 分に 5 通まで。
   */
  @post
  @operationId("createEmailVerification")
  @useAuth(NoAuth)
  op create(@body body: CreateEmailVerificationRequest):
    | AcceptedResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;
}

@route("/users")
@tag("users")
namespace Users {
  /**
   * メールのリンクのトークンで登録を終え、同時にログインする（アクセストークンとリフレッシュ
   * トークンの Cookie を付ける）。名前とパスワードは、メールを開いた人がここで決める。ほかの人が
   * 先に決めたパスワードでアカウントが作られることはない。
   */
  @post
  @operationId("createUser")
  @useAuth(NoAuth)
  op create(@body body: CreateUserRequest):
    | UserCreatedResponse
    | UnauthorizedProblemResponse
    | ConflictProblemResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;
}

@route("/password-resets")
@tag("password-resets")
namespace PasswordResets {
  /**
   * パスワードの再設定を頼む。そのアドレスにパスワードでログインするアカウントがあれば、リンクを
   * メールで送る。`PUT /api/password` がリンクのトークンで新しいパスワードを設定する（30 分）。
   *
   * 応答はいつも 202 で、何かを調べる前に返す。応答の内容からも、かかった時間からも、その
   * アドレスが登録済みかどうかは分からない。同じ宛先へ送るのは 1 分に 5 通まで。
   */
  @post
  @operationId("createPasswordReset")
  @useAuth(NoAuth)
  op create(@body body: CreatePasswordResetRequest):
    | AcceptedResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;
}

@route("/password")
@tag("password")
namespace PasswordChange {
  /**
   * メールのリンクのトークンで新しいパスワードを設定する。リンクが使えるのは 1 回だけ。その
   * ユーザーのログインはすべて終わり、誰もログインしていない状態になる。次のログインでは新しい
   * パスワードを使い、2 段階認証が有効なら 2 段階目も通る必要がある。
   */
  @put
  @operationId("updatePassword")
  @useAuth(NoAuth)
  op update(@body body: UpdatePasswordRequest):
    | NoContentResponse
    | UnauthorizedProblemResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;
}

@route("/session")
@tag("session")
namespace Session {
  /**
   * メールアドレスとパスワードでログインする（アクセストークンとリフレッシュトークンの Cookie を
   * 付ける）。ユーザーが 2 段階認証を有効にしていれば、応答は 202 になり、
   * `POST /api/session/second-factor` がログインを終える。同じアドレスへの試行は 1 分に 10 回までで、
   * 登録されていないアドレスも同じように数える（429）。
   */
  @post
  @operationId("createSession")
  @useAuth(NoAuth)
  op create(@body body: CreateSessionRequest):
    | UserCreatedResponse
    | SecondFactorRequiredResponse
    | UnauthorizedProblemResponse
    | ValidationProblemResponse
    | TooManyRequestsProblemResponse
    | InternalServerProblemResponse;

  /**
   * ログインの 2 段階目。認証アプリのコードかリカバリーコードを、1 段階目が付けた 2 段階目の
   * トークンの Cookie と一緒に送る（アクセストークンとリフレッシュトークンの Cookie を付ける）。
   * コードが使えるのは 1 回だけ。15 分のうちに 5 回間違えると、そのユーザーの 2 段階目を
   * ロックする（429）。
   */
  @route("/second-factor")
  @post
  @operationId("createSessionSecondFactor")
  @useAuth(NoAuth)
  op createSecondFactor(
    @body body: CreateSessionSecondFactorRequest,
    ...SecondFactorTokenCookie,
  ):
    | UserCreatedResponse
    | UnauthorizedProblemResponse
    | ValidationProblemResponse
    | TooManyRequestsProblemResponse
    | InternalServerProblemResponse;

  /** ログアウトする（リフレッシュトークンのログインを終わらせ、Cookie を消す）。ログインしていなくても成功する。 */
  @delete
  @operationId("deleteSession")
  @useAuth(NoAuth)
  op delete(...RefreshTokenCookie):
    | NoContentResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;
}

@route("/me")
@tag("me")
namespace Me {
  /** ログイン中のユーザーを返す。 */
  @get
  @operationId("readMe")
  op read():
    | UserResponse
    | UnauthorizedProblemResponse
    | InternalServerProblemResponse;

  /** 退会する（そのユーザーのすべてのログインを終わらせ、Cookie を消す）。 */
  @delete
  @operationId("deleteMe")
  op delete():
    | NoContentResponse
    | UnauthorizedProblemResponse
    | InternalServerProblemResponse;

  /** ログイン中の端末の一覧を、最後に使った順に返す。期限の切れたログインは入らない。 */
  @route("/devices")
  @get
  @operationId("readMeDevices")
  op readDevices():
    | DeviceListResponse
    | UnauthorizedProblemResponse
    | InternalServerProblemResponse;

  /**
   * この端末を除く、すべての端末をログアウトさせる。ほかに端末が無くても成功する。ログアウトさせた
   * 端末は、アクセストークンの期限（最長 5 分）が来るとログインし直しになる。
   */
  @route("/devices")
  @delete
  @operationId("deleteMeOtherDevices")
  op deleteOtherDevices():
    | NoContentResponse
    | UnauthorizedProblemResponse
    | InternalServerProblemResponse;

  /**
   * 選んだ端末をログアウトさせる。ほかの人の端末や、もう無い端末の ID を送っても何も起きない
   * （204）。ログアウトさせた端末は、アクセストークンの期限（最長 5 分）が来るとログインし直しになる。
   */
  @route("/devices/{id}")
  @delete
  @operationId("deleteMeDevice")
  op deleteDevice(
    /** ログアウトさせる端末の ID */
    @path id: DeviceId,
  ):
    | NoContentResponse
    | UnauthorizedProblemResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;

  /**
   * 2 段階認証の設定を始める。認証アプリ（TOTP）に入れる秘密を発行する。`PUT /api/me/totp` が
   * コードで設定を確かめるまで（10 分）、ログインは何も変わらない。もう一度始めると、秘密は
   * 新しいものに置き換わる。
   */
  @route("/totp")
  @post
  @operationId("createMeTotp")
  op createTotp():
    | TotpSetupCreatedResponse
    | UnauthorizedProblemResponse
    | ConflictProblemResponse
    | InternalServerProblemResponse;

  /**
   * 認証アプリのコードで設定を確かめ（アプリが秘密を持っていることの証明になる）、2 段階認証を
   * 有効にする。応答はリカバリーコード。
   */
  @route("/totp")
  @put
  @operationId("updateMeTotp")
  op updateTotp(@body body: UpdateMeTotpRequest):
    | RecoveryCodesResponse
    | UnauthorizedProblemResponse
    | ForbiddenProblemResponse
    | ConflictProblemResponse
    | ValidationProblemResponse
    | InternalServerProblemResponse;

  /**
   * 2 段階認証を無効にする。ログインしているだけでは足りず、認証アプリのコードかリカバリー
   * コードが要る。15 分のうちに 5 回間違えるとロックする（429）。
   */
  @route("/totp")
  @delete
  @operationId("deleteMeTotp")
  op deleteTotp(
    /** 認証アプリのコード、またはリカバリーコード。DELETE には本文が無いので、ヘッダーで送る */
    @header("Second-Factor-Code") code: SecondFactorCode,
  ):
    | NoContentResponse
    | UnauthorizedProblemResponse
    | ForbiddenProblemResponse
    | ConflictProblemResponse
    | ValidationProblemResponse
    | TooManyRequestsProblemResponse
    | InternalServerProblemResponse;
}

@route("/oauth")
@tag("oauth")
namespace Oauth {
  /**
   * GitHub ログインを始める。`state` と PKCE の verifier を Cookie に入れ、GitHub の認可画面へ
   * リダイレクトする。
   */
  @route("/github")
  @get
  @operationId("readOauthGithubAuthorization")
  @useAuth(NoAuth)
  op readGithubAuthorization(): FoundResponse | InternalServerProblemResponse;

  /**
   * GitHub からのコールバック。`state` を確かめ、`code` をプロフィールに交換してログインする
   * （アクセストークンとリフレッシュトークンの Cookie を付ける）。成功したら `/` へ、失敗したら
   * `/?error=oauth` へリダイレクトする。ユーザーが 2 段階認証を有効にしていれば、代わりに
   * 2 段階目のトークンの Cookie を付け、`/second-factor` へリダイレクトする。
   */
  @route("/github/callback")
  @get
  @operationId("readOauthGithubCallback")
  @useAuth(NoAuth)
  op readGithubCallback(
    /** GitHub が発行した認可コード */
    @query code?: AuthorizationCode,

    /** 認可リクエストの `state` */
    @query state?: OauthState,

    ...OauthCookies,
  ): FoundResponse | ValidationProblemResponse | InternalServerProblemResponse;

  /**
   * Google ログインを始める。`state` と PKCE の verifier を Cookie に入れ、Google の認可画面へ
   * リダイレクトする。
   */
  @route("/google")
  @get
  @operationId("readOauthGoogleAuthorization")
  @useAuth(NoAuth)
  op readGoogleAuthorization(): FoundResponse | InternalServerProblemResponse;

  /**
   * Google からのコールバック。`state` を確かめ、`code` をプロフィールに交換してログインする
   * （アクセストークンとリフレッシュトークンの Cookie を付ける）。成功したら `/` へ、失敗したら
   * `/?error=oauth` へリダイレクトする。ユーザーが 2 段階認証を有効にしていれば、代わりに
   * 2 段階目のトークンの Cookie を付け、`/second-factor` へリダイレクトする。
   */
  @route("/google/callback")
  @get
  @operationId("readOauthGoogleCallback")
  @useAuth(NoAuth)
  op readGoogleCallback(
    /** Google が発行した認可コード */
    @query code?: AuthorizationCode,

    /** 認可リクエストの `state` */
    @query state?: OauthState,

    ...OauthCookies,
  ): FoundResponse | ValidationProblemResponse | InternalServerProblemResponse;
}

@route("/.well-known/jwks.json")
@tag("jwks")
namespace WellKnownJwks {
  /** アクセストークンとリフレッシュトークンの署名を検証する公開鍵を返す。 */
  #suppress "typespeclint/operation-path" "JWK Set のパスは慣習で決まっている（RFC 8615 の `/.well-known/` と `jwks.json`）。この API が選んだ名前ではない。"
  @get
  @operationId("readJwks")
  @useAuth(NoAuth)
  op read(): JwksResponse | InternalServerProblemResponse;
}
