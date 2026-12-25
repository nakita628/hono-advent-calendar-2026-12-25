# hono-advent-calendar-2026-12-25

pnpm monorepo。Hono + Zod OpenAPI の認証を、エラー処理の書き方を変えて 3 通りで実装する。

| Package | 内容 |
| --- | --- |
| [`apps/zod-openapi-hono-auth`](apps/zod-openapi-hono-auth) | 素の TypeScript |
| [`apps/zod-openapi-hono-auth-effect`](apps/zod-openapi-hono-auth-effect) | [Effect](https://effect.website) |
| [`apps/zod-openapi-hono-auth-neverthrow`](apps/zod-openapi-hono-auth-neverthrow) | [neverthrow](https://github.com/supermacro/neverthrow) |
| [`e2e`](e2e/README.md) | 3 アプリに同じテストを流す Playwright の E2E（カバレッジ 100%） |
| [`packages/tsconfig`](packages/tsconfig/base.json) | 共通の tsconfig（`@packages/tsconfig/base.json`） |

構成は 3 アプリ共通: TypeSpec（`main.tsp`）→ hono-takibi → Hono API（`/api`）、TanStack Router、Cloudflare Workers。CSS は `apps/zod-openapi-hono-auth` が [Panda CSS](https://panda-css.com)、`apps/zod-openapi-hono-auth-effect` が Tailwind CSS、`apps/zod-openapi-hono-auth-neverthrow` が [StyleX](https://stylexjs.com/)。書き方は違っても、画面の見た目は 3 アプリとも同じ。

3 アプリとも、同じ API・同じ DB で次の認証を実装済み。

- メールアドレスとパスワード / GitHub / Google でのログイン（JWT + リフレッシュトークン）
- メールのリンクで進める登録とパスワードの再設定
- 2 段階認証（認証アプリの QR コードとリカバリーコード）
- ログイン中の端末の一覧。ほかの端末を、1 台ずつ、またはまとめてログアウトさせる
- 退会。アカウントの状態は `user_tmp`（仮登録）→ `user_active`（有効）→ `user_leave`（退会）と、行を次のテーブルに移して表す（[DB の設計](apps/zod-openapi-hono-auth-effect/README.md#db)）

画面の動き（素の TypeScript 版。見た目も動きも 3 アプリで同じ。[E2E](e2e/README.md#動作確認の-gif) のテストを録画したもので、GitHub / Google の認可画面はテスト用の代わり）:

| 登録 | ログイン | パスワードの再設定 |
| --- | --- | --- |
| <img src="apps/zod-openapi-hono-auth/gif/signup.gif" width="240" alt="届いたメールのリンクを開き、名前とパスワードを決めて登録する"> | <img src="apps/zod-openapi-hono-auth/gif/login.gif" width="240" alt="メールアドレスとパスワードでログインし、ログアウトする"> | <img src="apps/zod-openapi-hono-auth/gif/password-reset.gif" width="240" alt="届いたメールのリンクからパスワードを変える。前のパスワードではログインできない"> |

| GitHub でログイン | Google でログイン | ログイン中の端末 |
| --- | --- | --- |
| <img src="apps/zod-openapi-hono-auth/gif/github.gif" width="240" alt="GitHub のアカウントで登録し、もう一度同じアカウントに入る"> | <img src="apps/zod-openapi-hono-auth/gif/google.gif" width="240" alt="Google のアカウントで登録し、もう一度同じアカウントに入る"> | <img src="apps/zod-openapi-hono-auth/gif/devices.gif" width="240" alt="一覧から端末を 1 台ログアウトさせ、続けてほかの端末をまとめてログアウトさせる"> |

| 2 段階認証を有効にする | 2 段階認証でログイン | 退会 |
| --- | --- | --- |
| <img src="apps/zod-openapi-hono-auth/gif/two-step-setup.gif" width="240" alt="QR コードを出して 2 段階認証を有効にし、リカバリーコードを受け取る"> | <img src="apps/zod-openapi-hono-auth/gif/two-step-login.gif" width="240" alt="パスワードの後に、認証アプリのコードを入れてログインする"> | <img src="apps/zod-openapi-hono-auth/gif/leave.gif" width="240" alt="一度やめてから、退会する"> |

起動には鍵・D1・OAuth・メールの準備が要る（手順: [素の TypeScript](apps/zod-openapi-hono-auth/README.md) / [Effect](apps/zod-openapi-hono-auth-effect/README.md) / [neverthrow](apps/zod-openapi-hono-auth-neverthrow/README.md)）。メールは [Resend](https://resend.com) で送り、開発中は [resend-local](https://github.com/y-hiraoka/resend-local) が代わりに受け取る。

## ドキュメント

https://nakita628.github.io/hono-advent-calendar-2026-12-25/

3 アプリの README とソースのコメントから、[TypeDoc](https://typedoc.org) で作る。`main` に push すると、`.github/workflows/docs.yml` が作り直して公開する。

## 使っていないコードと依存

[knip](https://knip.dev) で探す。設定は直下の `knip.ts` 1 つで、3 アプリと `e2e` をまとめて調べる。

```bash
pnpm knip               # テストと設定ファイルも含めて調べる
pnpm knip --production  # 本番で動くコードだけを調べる。テストからしか使っていないものが見つかる
```

- 先に `pnpm build` を 1 度動かしておく。ルートの一覧（`src/routeTree.gen.ts`）は git に無く、作る前に調べると、画面のファイルがどれも「使っていない」と報告される
- 1 つのアプリだけを調べるときは、そのアプリのディレクトリで `pnpm knip`
- 見つかったものは、コードのほうを直す。knip から見えないだけのものは、`knip.ts` に理由を添えて書く

## コマンド

```bash
pnpm install
pnpm takibi   # main.tsp から routes / client / hooks / api.md を生成
pnpm -r hekireki  # schema.prisma から Drizzle のスキーマ・ER 図・DB の説明（各アプリの docs/）を生成
pnpm build
pnpm check    # フォーマット + lint + 型チェック
pnpm knip     # 使っていないファイル・export・依存を探す（先に pnpm build）
pnpm e2e      # 3 アプリの E2E とカバレッジ（初回は e2e/README.md の「実行」を参照）
pnpm docs:generate  # TypeDoc のサイトを dist-docs/ に作る（先に pnpm build）
pnpm --filter e2e gif  # README に貼っている GIF（各アプリの gif/）を録り直す

pnpm --filter zod-openapi-hono-auth mail  # resend-local。届いたメール: http://localhost:8005/dashboard/emails
pnpm --filter zod-openapi-hono-auth dev   # 別のターミナルで。http://localhost:8787
```
