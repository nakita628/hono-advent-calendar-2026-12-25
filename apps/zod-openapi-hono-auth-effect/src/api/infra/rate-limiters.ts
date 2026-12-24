import { env } from 'cloudflare:workers'

// 回数制限（Cloudflare の Rate Limiting バインディング）。回数と時間は `cloudflare.config.ts` に
// 書く。数えるのは Cloudflare の拠点ごとで、おおよその値になる。

/** パスワードでのログインの試行 */
export const loginRateLimiter = env.LOGIN_RATE_LIMITER

/** 登録とパスワード再設定のメール */
export const mailRateLimiter = env.MAIL_RATE_LIMITER
