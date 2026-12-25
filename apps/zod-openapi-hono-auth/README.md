# zod-openapi-hono-auth

メールアドレスとパスワード / GitHub / Google でログインし、JWT のアクセストークンとリフレッシュトークンで認証する。登録とパスワードの再設定はメールのリンクを通し、ログインには 2 段階認証（認証アプリのコード）を足せる。エラー処理は素の TypeScript（`class` + `throw` + `instanceof`）で書いている。

[`zod-openapi-hono-auth-effect`](../zod-openapi-hono-auth-effect/README.md) と同じ API・同じ DB を、Effect を使わずに実装したもの。比べるための実装なので、層の分け方と関数名は揃えてある。

## 画面の動き

[E2E](../../e2e/README.md#動作確認の-gif) のテストを録画したもの。GitHub / Google の認可画面は、テスト用の代わり。

| 登録                                                                                                      | ログイン                                                                                           | パスワードの再設定                                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| <img src="gif/signup.gif" width="240" alt="届いたメールのリンクを開き、名前とパスワードを決めて登録する"> | <img src="gif/login.gif" width="240" alt="メールアドレスとパスワードでログインし、ログアウトする"> | <img src="gif/password-reset.gif" width="240" alt="届いたメールのリンクからパスワードを変える。前のパスワードではログインできない"> |

| GitHub でログイン                                                                                      | Google でログイン                                                                                      | ログイン中の端末                                                                                                            |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| <img src="gif/github.gif" width="240" alt="GitHub のアカウントで登録し、もう一度同じアカウントに入る"> | <img src="gif/google.gif" width="240" alt="Google のアカウントで登録し、もう一度同じアカウントに入る"> | <img src="gif/devices.gif" width="240" alt="一覧から端末を 1 台ログアウトさせ、続けてほかの端末をまとめてログアウトさせる"> |

| 2 段階認証を有効にする                                                                                                  | 2 段階認証でログイン                                                                                          | 退会                                                                 |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| <img src="gif/two-step-setup.gif" width="240" alt="QR コードを出して 2 段階認証を有効にし、リカバリーコードを受け取る"> | <img src="gif/two-step-login.gif" width="240" alt="パスワードの後に、認証アプリのコードを入れてログインする"> | <img src="gif/leave.gif" width="240" alt="一度やめてから、退会する"> |

## 起動

このディレクトリで実行する。

```bash
pnpm install          # styled-system/（Panda CSS のランタイム）もここで生成される
pnpm keygen >> .env   # 鍵 3 つ（JWT_PRIVATE_KEY / JWT_PUBLIC_KEYS / TOTP_ENCRYPTION_KEY）を作って .env に足す。初回だけ
                      # 続けて .env.example の残り（GitHub / Google / メール）を .env に写す
pnpm generate         # src/db/schema.ts から migrations/ を作る
pnpm local:migrate    # ローカルの D1 に適用
pnpm mail             # 別のターミナルで。メールの受け皿（resend-local）を http://localhost:8005 で起動
pnpm dev              # http://localhost:8787
```

- 登録とパスワードの再設定はメールを通す。届いたメールは `http://localhost:8005/dashboard/emails` で読む。`pnpm mail` を起動していないと、API は 202 を返すがメールは届かず、サーバーのログに `メールを送れませんでした` と出る
- GitHub / Google を試さない場合も、4 つの値は空にできない（起動時に検証している）。適当な文字列を入れれば、パスワードでのログインは動く
- 仕組みは Effect 版と同じなので、説明は Effect 版の README に置いてある: [環境変数](../zod-openapi-hono-auth-effect/README.md#環境変数)・[メール](../zod-openapi-hono-auth-effect/README.md#メール)・[OAuth の登録](../zod-openapi-hono-auth-effect/README.md#oauth-の登録)・[登録](../zod-openapi-hono-auth-effect/README.md#登録とメールアドレスの確認)・[パスワードの再設定](../zod-openapi-hono-auth-effect/README.md#パスワードの再設定)・[2 段階認証](../zod-openapi-hono-auth-effect/README.md#2-段階認証)・[トークンの扱い](../zod-openapi-hono-auth-effect/README.md#トークンの扱い)・[ログイン中の端末](../zod-openapi-hono-auth-effect/README.md#ログイン中の端末)・[認証のベストプラクティスとの対応](../zod-openapi-hono-auth-effect/README.md#認証のベストプラクティスとの対応)・[DB と日次の処理](../zod-openapi-hono-auth-effect/README.md#db)

| コマンド        | 何をするか                                                                             |
| --------------- | -------------------------------------------------------------------------------------- |
| `pnpm test`     | テスト（Vite+ の `vp test`。先に `pnpm generate` で migrations/ を作っておく）         |
| `pnpm coverage` | テスト + カバレッジ（100% を下回ると失敗する）                                         |
| `pnpm check`    | フォーマット + lint + 型チェック                                                       |
| `pnpm knip`     | 使っていないコードと依存を探す（[knip](https://knip.dev)。先に `pnpm build`）          |
| `pnpm takibi`   | `main.tsp` から `src/api/routes`・`src/lib/client.ts`・`src/hooks`・`api.md`           |
| `pnpm hekireki` | `schema.prisma` から `src/db/schema.ts`（Drizzle）・`ER.png`・`docs/`（DB の説明）     |
| `pnpm keygen`   | 署名鍵と、2 段階認証の秘密を暗号化する鍵を作る（`.env` に足す 3 行を出力する）         |
| `pnpm mail`     | [resend-local](https://github.com/y-hiraoka/resend-local) を起動する（メールの受け皿） |

## 構成

```
main.tsp            API の定義（TypeSpec）
schema.prisma       DB の定義
docs/               schema.prisma から生成（hekireki。テーブルの説明・ER 図・クエリの例。編集しない）
panda.config.ts     Panda CSS の設定と、デザイントークン
src/
  index.ts          Worker の入口（HTTP のリクエストと、日次の処理）
  api/
    routes/         main.tsp から生成（hono-takibi。編集しない）
    middleware/     認証（アクセストークンの検証と、リフレッシュトークンでの更新）と、User-Agent の受け取り
    handlers/       HTTP ⇄ ユースケース。知っているエラーを try / catch で応答に変える。日次の処理の入口も置く
    usecases/       1 エンドポイント（と日次の処理）= 1 ユースケース。手順と分岐を書く
    services/       D1・外部 API（GitHub / Google / Resend）・暗号（JWT・TOTP・bcrypt）・User-Agent の読み取り。1 関数 = 1 つの仕事
    domain/         純粋関数（期限・プロフィール・トークンの状態・メールの文面・2 段階目のロック・端末の名前）
    errors/         エラーの class
    constants/      Cookie の名前・有効期限・間違いの上限など
    lib/            Hono の Env 型
    infra/          Drizzle（D1）と、回数制限（Rate Limiting バインディング）
  data/env.ts       環境変数の検証
  db/schema.ts      schema.prisma から生成（hekireki。編集しない）
  components/       画面の部品（Button・TextField・Alert・Card・Section・Toaster）
  features/auth/    画面（ログイン・登録・パスワードの再設定・2 段階認証・ログイン中の端末・アカウント）
  routes/           画面のルート（TanStack Router。/・/signup・/forgot-password・/reset-password・/second-factor）
  hooks/・lib/      main.tsp から生成（TanStack Query・Hono Client）
scripts/            鍵を作る（pnpm keygen）
test/               単体テストの土台（Miniflare の D1、偽の fetch、偽の Resend、リクエストの送信）
styled-system/      panda codegen が生成（コミットしない）
```

DB のテーブルごとの説明と、Drizzle でのクエリの例は [docs/README.md](./docs/README.md) にある。読むときの注意は [Effect 版の README](../zod-openapi-hono-auth-effect/README.md#db) に書いた。

依存の向きは `handlers → usecases → services → infra`。`domain` はどの層にも依存しない（使うのは zod だけ）。

## 素の TypeScript でのエラー処理

失敗は `Error` を継承した class を `throw` し、呼び出し側が `instanceof` で見分ける。

ヘルパー関数は作らない。`src/` に書く関数は、層の入り口（handler・middleware・usecase・service・domain）と画面の部品だけ。同じ手順が 2 か所に出てきても切り出さず、その場に書く（2 段階目のコードの確認は、`createSessionSecondFactor` と `deleteTotp` の両方に書いてある）。

```ts
// errors: class で種類を表す
export class UnauthorizedError extends Error {
  override readonly name = 'UnauthorizedError'
}

// usecase: 入力は type、失敗は throw
type CreateUserInput = {
  readonly token: string
  readonly name: string
  readonly password: string
  readonly userAgent: string | undefined
}

export async function createUser(input: CreateUserInput) {
  const now = new Date()
  const tmp = await UserTmpService.readUserTmp({ token: input.token, now })
  if (tmp === undefined) {
    throw new UnauthorizedError('リンクが無効か、期限が切れています。')
  }
  // ...
}

// handler: 知っているエラーだけを応答に変え、残りは投げ直す
try {
  const session = await UserUseCase.createUser({ ... })
  return c.json(UserSchema.parse(session.user), 201)
} catch (error) {
  if (error instanceof UnauthorizedError) {
    return c.json({ ... }, 401)
  }
  if (error instanceof ConflictError) {
    return c.json({ ... }, 409)
  }
  throw error // DatabaseError や想定外の例外は app.onError が 500 にする
}
```

| エラー                      | 出どころ                                        | 応答                                                                                                                                              |
| --------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UnauthorizedError`         | usecase                                         | handler が 401 にする                                                                                                                             |
| `ForbiddenError`            | usecase（2 段階認証の確認・解除でコードが違う） | handler が 403 にする                                                                                                                             |
| `ConflictError`             | usecase                                         | handler が 409 にする                                                                                                                             |
| `TooManyRequestsError`      | usecase（ログインの回数制限、2 段階目のロック） | handler が 429 にし、`retryAfter` を `Retry-After` ヘッダーに入れる                                                                               |
| `InvalidTokenError`         | service（JWT の検証）・usecase                  | middleware が 401 にする（Cookie も消す）。ログアウトでは「終わらせるものが無い」。2 段階目のトークンなら usecase が `UnauthorizedError` に変える |
| `UniqueConstraintError`     | service（D1 の一意制約）                        | usecase が `ConflictError`・読み直し・「使用済みのコード」に変える。handler には届かない                                                          |
| `ForeignKeyConstraintError` | service（D1 の外部キー制約）                    | usecase が `InvalidTokenError` に変える（更新と同時にログアウトされたとき）                                                                       |
| `OauthProviderError`        | service（GitHub / Google の応答）               | handler が `/?error=oauth` へリダイレクトし、状態コードと本文をログに出す                                                                         |
| `MailError`                 | service（Resend）                               | 応答は変えず、ログに出すだけ。リンクのメールは 202 を返したあとに送る。パスワード変更のお知らせは、失敗しても 204 のまま                          |
| `DatabaseError`             | service                                         | handler も usecase も catch しない。`app.onError` が原因をログに出して 500 にする。応答のあとの仕事と日次の処理では、handler がログに出す         |
| 想定外の例外                | —                                               | `app.onError` が 500 にする                                                                                                                       |

OAuth のコールバックは画面遷移なので、`UnauthorizedError` と `ConflictError` も `/?error=oauth` へのリダイレクトにしている。

### 応答のあとに続ける仕事

登録とパスワード再設定のリンクは、先に 202 を返してから、アドレスを調べて送る（Workers の `waitUntil`）。応答の内容と時間から、登録の有無が分からないようにするため。

このときに投げられたエラーは、handler の try / catch にも `app.onError` にも届かない。handler はもう応答を返しているためで、何もしなければログにも出ないまま消える（ローカルの Miniflare で確かめた）。そこで、この仕事を始める 2 つの handler は、`waitUntil` に渡す仕事に `.catch` を付け、失敗をそこで受けてログに出す。応答はもう変えられないので種類では分けず、エラーをそのまま渡す（`cause` に入れた元の原因まで出る）。

```ts
// handler: 仕事を始めて、終わりを待たずに応答を返す
c.executionCtx.waitUntil(
  EmailVerificationUseCase.createEmailVerification({
    email: data.email,
    origin: new URL(c.req.url).origin,
  }).catch((error: unknown) => {
    console.error('メールを送れませんでした', error)
  }),
)
return c.body(null, 202, { 'Cache-Control': 'no-store' })
```

### Effect 版との違い

| 観点                 | 素の TypeScript（このアプリ）                                                                                                   | Effect 版                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 失敗の表し方         | `throw new XxxError()`                                                                                                          | `Schema.TaggedError` を値として返す                                          |
| 見分け方             | `catch (error)` の `error` は `unknown`。`instanceof` で絞る                                                                    | `_tag` を `Match.tag` で分ける                                               |
| 関数が何で失敗するか | 型に現れない。JSDoc の `@throws` に書くだけで、コンパイラは確かめない                                                           | 戻り値の型に現れる                                                           |
| 対応漏れ             | 気づけない。catch しなかったエラーは `app.onError` で 500 になる                                                                | `Match.exhaustive` が型エラーにする                                          |
| 入力の型             | `type XxxInput = { ... }`。`userId` も `email` もただの `string`                                                                | zod の brand。`UserId` に `Email` を渡すと型エラー                           |
| 500 の扱い           | 投げっぱなしで `app.onError` に集まる（handler ごとに書かなくてよい）                                                           | handler ごとに `DatabaseError` を 500 に対応させる                           |
| 応答のあとの失敗     | `app.onError` に届かないので、handler が `waitUntil` に渡す仕事に `.catch` を付けて受ける。付け忘れても、コンパイラは気づかない | 仕事の失敗も型に現れる。handler が `Match.exhaustive` で種類ごとにログに出す |
| 途中のエラーの変換   | そこから先を try で囲み、catch で変換したいエラーだけを別のエラーに変える。残りは投げ直す                                       | `Effect.result` で結果を受け取り、`if (Result.isFailure(…))` で分ける        |

## テスト

単体テストは Vite+（`vp test`）で動かし、対象のファイルの隣に `*.test.ts` を置く。

| 層                         | やり方                                                                                                                                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain/`                  | 純粋関数をそのまま呼ぶ                                                                                                                                                                                                                   |
| `services/`                | 本物の D1（Miniflare のインメモリ）に読み書きする。GitHub / Google / Resend への `fetch` だけを偽物にする                                                                                                                                |
| `usecases/`                | 本物の service と D1 で通す。時計を進めて期限を確かめ、競合は service を 1 回だけ差し替えて再現する。メールは偽の Resend で受け取り、本文のリンクからトークンを読む。間違ったコードを同時に 30 個送り、確かめるのが 5 個だけなことも見る |
| `handlers/`・`middleware/` | usecase を `vi.mock` で差し替え、エラーの class ごとの応答（401・403・409・429・リダイレクト・500）と Cookie を確かめる。応答のあとに続けた仕事の失敗が、ログに出ることも見る                                                            |
| `data/env.ts`              | 環境変数を差し替えて読み込み直し、無い・空・不正な変数があると起動時に落ちて何を設定するかを伝えることと、鍵がメッセージに出ないことを確かめる                                                                                           |

- `vitest.config.ts` が `cloudflare:workers` を `test/cloudflare-workers.ts` に差し替える。`env.DB` は Miniflare の D1 で、`migrations/` の SQL を流してある。回数制限は、数えるだけの偽物にしてある。鍵はテストファイルごとに作る
- テストごとに `users` と `user_tmp`（仮登録）を空にする（ほかのテーブルは `ON DELETE CASCADE` で消える）
- 認証アプリの代わりは otpauth（`test/users.ts`）。Resend の SDK は本物を動かし、`fetch` だけを差し替える（`test/mails.ts`）
- DB の失敗（`DatabaseError`）は、Drizzle の `db.batch` / `db.select` を投げるように差し替えて起こす。一意制約と外部キー制約は本物の D1 で起こす
- カバレッジの対象は `src/api`（生成される `routes/` を除く）と `src/data`。しきい値は 100%
- Node 24 では `Uint8Array.prototype.toBase64` などに V8 のフラグ（`--js-base-64`）が要るので、`vitest.config.ts` の `execArgv` で渡している。このフラグで有効になる `toBase64` / `toHex` は、`subarray` で作ったビューをバッファの先頭から読んでしまう（Workers では正しく動く）。jose が JWE でその形のビューを使うので、`test/base64.ts` が直している

画面と、ビルドした Worker の全体は、E2E が確かめる。3 アプリ共通で、リポジトリ直下の [`e2e/`](../../e2e/README.md) にある（直下で `pnpm e2e`）。カバレッジは画面と Worker の `src/` を合わせて 100%。

## 画面のスタイル

スタイルは [Panda CSS](https://panda-css.com) で書く。`css()` / `cva()` の呼び出しをビルド時に読み取り、使った分だけの CSS を出す。見た目は 3 アプリで同じで、違うのは書き方だけ（Effect 版は [Tailwind CSS](../zod-openapi-hono-auth-effect/README.md#画面のスタイル)、neverthrow 版は [StyleX](../zod-openapi-hono-auth-neverthrow/README.md#画面のスタイル)）。

- `panda.config.ts`: 設定と、デザイントークン（色・余白・角丸・文字）。色は明るい配色（`base`）と暗い配色（`_osDark`）の値を一緒に書く。既定のテーマ（`@pandacss/preset-panda`）は入れず、ユーティリティ（`bg` や `px` など）を持つ `@pandacss/preset-base` だけを使う
- `postcss.config.cjs`: Vite が CSS を処理するときに Panda を通す
- `src/index.css`: `@layer reset, base, tokens, recipes, utilities;` の 1 行。Panda がここに CSS を出す
- `styled-system/`: `panda codegen` が生成する `css()` などのランタイム。`pnpm install`（`prepare`）と `pnpm build` で作り直す

```tsx
import { css } from 'styled-system/css'

;<h1 className={css({ fontSize: 'xl', fontWeight: 'bold', lineHeight: 1.25 })}>ログイン</h1>
```

- `src/components/button.tsx`: ボタンとリンクの見た目は、`cva()` の `variant`（どんな操作か）と `size` だけで決まる。`className` は受け取らない
- お知らせ（「退会しました。」など）と退会の確認は、[react-hot-toast](https://react-hot-toast.com) のトーストで出す。キューとタイマーはライブラリに任せ、見た目だけを `src/components/toaster.tsx` で描く
- 文字と背景のコントラストは、どちらの配色でも 4.5:1 以上、入力欄やボタンの枠は 3:1 以上にしている

## 含めていないもの

Effect 版の README「[含めていないもの](../zod-openapi-hono-auth-effect/README.md#含めていないもの)」と同じ（IP アドレスごとの回数制限、漏れたパスワードとの照合、リカバリーコードの再発行、端末をログアウトさせる前の再認証、セキュリティヘッダーなど）。
