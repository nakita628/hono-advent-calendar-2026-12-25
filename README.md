# hono-advent-calendar-2026-12-25

pnpm monorepo。Hono + Zod OpenAPI の認証を、エラー処理の書き方を変えて 3 通りで実装する。

| Package | 内容 |
| --- | --- |
| [`apps/zod-openapi-hono-auth`](apps/zod-openapi-hono-auth) | 素の TypeScript |
| [`apps/zod-openapi-hono-auth-effect`](apps/zod-openapi-hono-auth-effect) | [Effect](https://effect.website) |
| [`apps/zod-openapi-hono-auth-neverthrow`](apps/zod-openapi-hono-auth-neverthrow) | [neverthrow](https://github.com/supermacro/neverthrow) |
| [`packages/tsconfig`](packages/tsconfig) | 共通の tsconfig（`@packages/tsconfig/base.json`） |

構成は 3 アプリ共通: TypeSpec（`main.tsp`）→ hono-takibi → Hono API（`/api`）、TanStack Router、Cloudflare Workers。CSS は `apps/zod-openapi-hono-auth` が [Panda CSS](https://panda-css.com)、`apps/zod-openapi-hono-auth-effect` が Tailwind CSS、`apps/zod-openapi-hono-auth-neverthrow` が [StyleX](https://stylexjs.com/)。

3 アプリとも、同じ API・同じ DB で次の認証を実装済み。

- メールアドレスとパスワード / GitHub / Google でのログイン（JWT + リフレッシュトークン）
- メールのリンクで進める登録とパスワードの再設定
- 2 段階認証（認証アプリの QR コードとリカバリーコード）

起動には鍵・D1・OAuth・メールの準備が要る（手順: [素の TypeScript](apps/zod-openapi-hono-auth/README.md) / [Effect](apps/zod-openapi-hono-auth-effect/README.md) / [neverthrow](apps/zod-openapi-hono-auth-neverthrow/README.md)）。メールは [Resend](https://resend.com) で送り、開発中は [resend-local](https://github.com/y-hiraoka/resend-local) が代わりに受け取る。

## コマンド

```bash
pnpm install
pnpm takibi   # main.tsp から routes / client / hooks / api.md を生成
pnpm build
pnpm check    # フォーマット + lint + 型チェック

pnpm --filter zod-openapi-hono-auth mail  # resend-local。届いたメール: http://localhost:8005/dashboard/emails
pnpm --filter zod-openapi-hono-auth dev   # 別のターミナルで。http://localhost:8787
```
