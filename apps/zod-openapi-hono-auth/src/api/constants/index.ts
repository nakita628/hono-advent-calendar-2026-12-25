// API の固定値。そのまま書き（スキーマもパースも無し）、使う場所で import する。
// 1 か所でしか使わない値は、その場所に直接書く。

/**
 * bcrypt のコスト係数。
 * Cloudflare Workers は 1 リクエストの CPU 時間に上限があるので、bcryptjs の既定値（10）を
 * そのまま使う。上げるときは CPU の上限（`limits.cpu_ms`）も一緒に上げる。
 */
export const BCRYPT_COST = 10

/** この API が署名するすべての JWT の `iss`。発行者が違うトークンは拒否する。 */
export const TOKEN_ISSUER = 'zod-openapi-hono-auth'

/** アクセストークンの `aud`。この API 自身を指す。 */
export const ACCESS_TOKEN_AUDIENCE = 'zod-openapi-hono-auth-api'

/**
 * リフレッシュトークンの `aud`。アクセストークンとは別の値なので、一方がもう一方として
 * 通ることはない。
 */
export const REFRESH_TOKEN_AUDIENCE = 'zod-openapi-hono-auth-refresh'

/** アクセストークンの `typ`（RFC 9068）。 */
export const ACCESS_TOKEN_TYPE = 'at+jwt'

/** リフレッシュトークンの `typ`。audience と同じく、検証時に確かめる。 */
export const REFRESH_TOKEN_TYPE = 'rt+jwt'

/** 2 段階目のトークンの `typ`。2 段階目を待っているログインのトークン。 */
export const SECOND_FACTOR_TOKEN_TYPE = '2fa+jwt'

/**
 * 2 段階目のトークンの `aud`。アクセストークンともリフレッシュトークンとも別の値なので、
 * 2 段階目でしか通らない。
 */
export const SECOND_FACTOR_TOKEN_AUDIENCE = 'zod-openapi-hono-auth-second-factor'

/** アクセストークンの有効期間（秒）。5 分。Cookie の Max-Age にも使う。 */
export const ACCESS_TOKEN_MAX_AGE = 60 * 5

/** 2 段階目のトークンの有効期間（秒）。10 分。Cookie の Max-Age にも使う。 */
export const SECOND_FACTOR_TOKEN_MAX_AGE = 60 * 10

/** 登録のメールのリンクが使える時間（秒）。24 時間。メールにも同じ時間を書く。 */
export const EMAIL_VERIFICATION_MAX_AGE = 60 * 60 * 24

/** パスワード再設定のメールのリンクが使える時間（秒）。30 分。メールにも同じ時間を書く。 */
export const PASSWORD_RESET_MAX_AGE = 60 * 30

/** 2 段階目をロックする、間違ったコードの回数。 */
export const SECOND_FACTOR_MAX_FAILURES = 5

/**
 * 2 段階目の間違ったコードを数える時間であり、ロックが続く時間（秒）。15 分。コードは 6 桁なので、
 * ロックが無ければ総当たりで当てられる。
 */
export const SECOND_FACTOR_LOCK_SECONDS = 60 * 15

/** 未使用のリフレッシュトークンの有効期間（秒）。7 日。Cookie の Max-Age にも使う。 */
export const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 7

/** ログイン（リフレッシュトークンの系列）の有効期間（秒）。30 日。ローテーションでは延びない。 */
export const REFRESH_TOKEN_FAMILY_MAX_AGE = 60 * 60 * 24 * 30

/**
 * 置き換えられた直後のリフレッシュトークンに、後継のトークンを返す猶予（秒）。同時に送られた
 * リクエストは同じリフレッシュトークンを持っている。最初の 1 つがローテーションするので、
 * 残りをリプレイと見なしてはいけない。この時間を過ぎた置き換え済みのトークンは再利用と
 * 見なし、ログインを失効させる。
 */
export const REFRESH_TOKEN_REUSE_GRACE = 30

/**
 * アクセストークンの Cookie 名（プレフィックス無し）。hono/cookie は `prefix: 'host'` で
 * 呼ぶと `__Host-` を付けるので、実際に送られる Cookie は `__Host-access_token` になる。
 * このプレフィックスがあると、ブラウザは `Secure`・`Path=/`・`Domain` 無しのときだけ受け入れる。
 */
export const ACCESS_TOKEN_COOKIE = 'access_token'

/** リフレッシュトークンの Cookie 名（`__Host-` プレフィックス無し）。 */
export const REFRESH_TOKEN_COOKIE = 'refresh_token'

/**
 * 2 段階目のトークンの Cookie 名（`__Host-` プレフィックス無し）。属性はログインの Cookie と同じ
 * （`HttpOnly`・`Secure`・`SameSite=Strict`・`Path=/`）で、有効期間は 10 分。
 */
export const SECOND_FACTOR_TOKEN_COOKIE = 'second_factor_token'

/** 認可リクエストの `state` を保持する Cookie 名（`__Host-` プレフィックス無し）。 */
export const OAUTH_STATE_COOKIE = 'oauth_state'

/** PKCE の verifier を保持する Cookie 名（`__Host-` プレフィックス無し）。 */
export const OAUTH_VERIFIER_COOKIE = 'oauth_verifier'

/** 認可リクエストの Cookie の有効期間（秒）。10 分。 */
export const OAUTH_COOKIE_MAX_AGE = 60 * 10
