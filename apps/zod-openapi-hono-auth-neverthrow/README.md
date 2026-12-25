# zod-openapi-hono-auth-neverthrow

メールアドレスとパスワード / GitHub / Google でログインし、JWT のアクセストークンとリフレッシュトークンで認証する。登録とパスワードの再設定はメールのリンクを通し、ログインには 2 段階認証（認証アプリのコード）を足せる。失敗は [neverthrow](https://github.com/supermacro/neverthrow) の `Result` で返し、型と関数の組み立ては『[関数型ドメインモデリング](https://www.amazon.co.jp/dp/4048931164)』（Scott Wlaschin 著）の考え方に沿っている。画面は [StyleX](https://stylexjs.com/) で書いている。

[`zod-openapi-hono-auth-effect`](../zod-openapi-hono-auth-effect/README.md) と同じ操作ができる。API の定義（`main.tsp`）はアプリ名とコメントを除いて Effect 版と同じ、DB の定義（`schema.prisma`）はまったく同じで、画面の項目と文言も同じ。バックエンドの層（`handlers`・`usecases`・`services`・`domain`）と、usecase・service の関数名も同じにしてある。違うのは、失敗の運び方（Effect → neverthrow）、domain の書き方（状態と判断を選択型で返す）、CSS の書き方（Tailwind CSS → StyleX）。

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
pnpm install
pnpm keygen >> .env   # 鍵 3 つ（JWT_PRIVATE_KEY / JWT_PUBLIC_KEYS / TOTP_ENCRYPTION_KEY）を作って .env に足す。初回だけ
                      # 続けて .env.example の残り（GitHub / Google / メール）を .env に写す
pnpm generate         # src/db/schema.ts から migrations/ を作る（migrations/ は git に入れていない）
pnpm local:migrate    # ローカルの D1 に適用
pnpm mail             # 別のターミナルで。メールの受け皿（resend-local）を http://localhost:8005 で起動
pnpm dev              # http://localhost:8787
```

- `http://localhost:8787` で開く。Cookie は `Secure` なので、LAN の IP（`http://192.168.x.x:8787` など）ではログインできない
- 登録とパスワードの再設定はメールを通す。届いたメールは `http://localhost:8005/dashboard/emails` で読む。`pnpm mail` を起動していないと、API は 202 を返すがメールは届かず、サーバーのログに `メールエラー` が出る
- GitHub / Google を試さない場合も、4 つの値は空にできない（起動時に検証している）。適当な文字列を入れれば、パスワードでのログインは動く

| コマンド              | 何をするか                                                                             |
| --------------------- | -------------------------------------------------------------------------------------- |
| `pnpm check`          | フォーマット + lint + 型チェック（Vite+。設定は `vite.config.ts`）                     |
| `pnpm knip`           | 使っていないコードと依存を探す（[knip](https://knip.dev)。先に `pnpm build`）          |
| `pnpm test`           | 単体テスト（Vitest。`src/api/domain` の純粋関数だけ）                                  |
| `pnpm takibi`         | `main.tsp` から `src/api/routes`・`src/lib/client.ts`・`src/hooks`・`api.md`           |
| `pnpm hekireki`       | `schema.prisma` から `src/db/schema.ts`（Drizzle）・`ER.png`・`docs/`（DB の説明）     |
| `pnpm keygen`         | 署名鍵と、認証アプリの秘密を暗号化する鍵を作る（`.env` に足す 3 行を出力する）         |
| `pnpm mail`           | [resend-local](https://github.com/y-hiraoka/resend-local) を起動する（メールの受け皿） |
| `pnpm build`          | Worker と画面をビルドする                                                              |
| `pnpm remote:migrate` | 本番の D1 にマイグレーションを適用                                                     |

## 環境変数

`.env` に置く。本番は `cf deploy --secrets-file <ファイル>` で渡す。起動時に `src/data/env.ts` が検証し、足りない・壊れている・鍵の組が合わないときは、その場で落とす。名前は Effect 版と同じで、署名鍵の入れ替え方・デプロイするときに見直す値・OAuth の登録手順も [Effect 版の README](../zod-openapi-hono-auth-effect/README.md#環境変数) のとおり。

| 名前                                        | 用途                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `JWT_PRIVATE_KEY`                           | トークンに署名する Ed25519 の秘密鍵（JWK の JSON 文字列）。外に出さない                                      |
| `JWT_PUBLIC_KEYS`                           | トークンを検証する公開鍵のセット（JWK Set の JSON 文字列）。`/api/.well-known/jwks.json` で配る              |
| `TOTP_ENCRYPTION_KEY`                       | 認証アプリの秘密を暗号化して保存する AES-256 の鍵。外に出さない。変えると、保存済みの秘密を復号できなくなる  |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub ログイン。コールバックは `<origin>/api/oauth/github/callback`                                         |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google ログイン。リダイレクト URI は `<origin>/api/oauth/google/callback`                                    |
| `RESEND_API_KEY`                            | [Resend](https://resend.com) の API キー（`re_` で始まる）。resend-local は `re_` で始まれば何でも受け付ける |
| `RESEND_BASE_URL`                           | メールの送り先。ローカルは `http://localhost:8005`（resend-local）、本番は `https://api.resend.com`          |
| `MAIL_FROM`                                 | メールの差出人。本番は Resend で確認済みのドメインのアドレスにする                                           |

## メールと 2 段階認証

| 操作                     | 画面                                            | API                                                                                   | 決まり                                                                                                                                                       |
| ------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 登録                     | `/` → メール → `/signup`                        | `POST /api/email-verifications` → `POST /api/users`                                   | リンクは 24 時間、1 回だけ。登録済みかどうかは応答に出さない（いつも 202）                                                                                   |
| ログイン                 | `/`                                             | `POST /api/session`                                                                   | 同じアドレスへの試行は 1 分に 10 回まで。超えると、正しいパスワードでも 429                                                                                  |
| パスワードの再設定       | `/forgot-password` → メール → `/reset-password` | `POST /api/password-resets` → `PUT /api/password`                                     | リンクは 30 分、1 回だけ。変更すると、そのユーザーの全ログインが終わる。2 段階認証は解除しない                                                               |
| 2 段階認証を有効にする   | `/`（アカウント）                               | `POST /api/me/totp` → `PUT /api/me/totp`                                              | QR コードを読み取り、10 分以内にアプリのコードを 1 回通す。リカバリーコードを 10 個、1 回だけ表示する                                                        |
| 2 段階認証でログインする | `/` → `/second-factor`                          | `POST /api/session`（または OAuth のコールバック）→ `POST /api/session/second-factor` | 1 段階目では、まだログインしていない（パスワードなら 202、OAuth なら `/second-factor` へリダイレクト）。15 分以内に 5 回間違えると、正しいコードも含めて 429 |
| 2 段階認証を無効にする   | `/`（アカウント）                               | `DELETE /api/me/totp`                                                                 | ログイン中でも、認証アプリのコードかリカバリーコードが要る                                                                                                   |
| 端末の管理               | `/`（アカウント）                               | `GET /api/me/devices`・`DELETE /api/me/devices`・`DELETE /api/me/devices/{id}`        | ログイン 1 回を 1 台と数える。ほかの端末を、1 台ずつ、またはまとめてログアウトさせる。させた端末が使えなくなるのは、最長 5 分後                              |
| 退会                     | `/`（アカウント）                               | `DELETE /api/me`                                                                      | すべての端末のログインが、その場で終わる。残りのデータは、1 日 1 回の処理（Cron Triggers）が消す                                                             |

- **メール**: [Resend](https://resend.com) の公式 SDK で送る。ローカルでは resend-local が Resend の代わりに受け取って並べる（実際には送らない）。送り先は `RESEND_BASE_URL` で決まるので、コードは本番と同じ。同じ宛先へは、登録と再設定を合わせて 1 分に 5 通まで（超えた分は送らず、応答は 202 のまま）
- **リンクのトークン**: 256bit の乱数。DB に入れるのはハッシュだけで、URL では `#` 以降に付ける（サーバーのログに残らない）
- **JWT と暗号化**: [jose](https://github.com/panva/jose)。トークンの種類ごとに `typ` と `aud` を変えてあるので、2 段階目を待つトークンはアクセストークンとしては通らない。認証アプリの秘密も jose で暗号化（JWE）してから保存する
- **認証アプリ**: コード（TOTP）の生成と照合は [otpauth](https://github.com/hectorm/otpauth)、QR コードは [uqr](https://github.com/unjs/uqr)。QR コードは画面の中で作り、秘密を外部のサービスに送らない

シーケンス図と、こう決めた理由は Effect 版の README にある（[メール](../zod-openapi-hono-auth-effect/README.md#メール)・[2 段階認証](../zod-openapi-hono-auth-effect/README.md#2-段階認証)・[ログイン中の端末](../zod-openapi-hono-auth-effect/README.md#ログイン中の端末)）。トークンの扱いと DB の設計も同じ。

## 構成

```
main.tsp                    API の定義（TypeSpec）
schema.prisma               DB の定義
docs/                       schema.prisma から生成（hekireki。テーブルの説明・ER 図・クエリの例。編集しない）
vite.config.ts              Vite+ の設定はこの 1 つ（dev / build・lint / format・単体テスト・StyleX）
src/
  index.ts                  Worker の入口（HTTP のリクエストと、日次の処理）
  api/
    routes/                 main.tsp から生成（hono-takibi。編集しない）
    handlers/               HTTP ⇄ usecase。入力は c.req.valid()、結果は .match() で応答にする。日次の処理の入口も置く
    usecases/               1 操作 = 1 関数。service と domain を上から順に呼び、失敗は Result で返す
    services/               D1・外部 API（GitHub・Google・Resend）・JWT・TOTP・bcrypt・User-Agent の読み取り。1 関数 = 1 つの仕事
    domain/                 純粋関数。状態と判断を選択型で返す。zod だけに依存する。同名の .test.ts
    middleware/             認証（アクセストークンの検証と、リフレッシュ）と、User-Agent の受け取り
    errors/                 エラーの値を作る関数
    constants/              決まった値（有効期限・間違いの上限・Cookie の名前・iss / aud / typ）
    lib/                    Hono の Env 型
    infra/                  Drizzle（D1）と、回数制限（Rate Limiting バインディング）
  data/env.ts               環境変数の検証
  db/schema.ts              schema.prisma から生成（hekireki。編集しない）
  styles/tokens.stylex.ts   デザイントークン（色は CSS 変数、余白・角丸・文字は定数）
  style.css                 リセット（@layer reset）。ビルドでは StyleX の CSS がここに足される
  components/               画面の部品（Button・TextField・Alert・Card・Section・Toaster）
  features/auth/            画面（ログイン・登録・パスワードの再設定・2 段階認証・ログイン中の端末・アカウント）
  routes/                   画面のルート（TanStack Router）
  hooks/・lib/              main.tsp から生成（TanStack Query・Hono Client）
scripts/keygen.ts           鍵を作る（JWT の署名鍵と、認証アプリの秘密を暗号化する鍵）
```

DB のテーブルごとの説明と、Drizzle でのクエリの例は [docs/README.md](./docs/README.md) にある。読むときの注意は [Effect 版の README](../zod-openapi-hono-auth-effect/README.md#db) に書いた。

層の分け方（`handlers`・`usecases`・`services`・`domain`）と、usecase・service の関数名は、素の TypeScript 版・Effect 版と揃えてある。`domain` は zod だけに依存する純粋関数で、neverthrow も import しない。このアプリの domain は、状態と判断を選択型で返す（[状態と判断を選択型で表す](#状態と判断を選択型で表す)）。その分、domain の関数は他の 2 つの実装より多い。

依存の向きは 1 方向。

```
handlers  →  usecases  →  services  →  infra
                ↓
             domain
```

- `domain` は usecase からだけ呼び、zod 以外に依存しない（neverthrow も import しない）
- usecase どうし、service どうしは呼び合わない。組み合わせは 1 つの usecase に上から書く
- `middleware` は service（トークンの検証）と usecase（リフレッシュ）を呼ぶ
- `constants`・`errors`・`lib` はどの層にも依存しない
- 生成したスキーマ（`@/api/routes` の `*Schema`）を使うのは handler だけ。ルートの定義と handler を結び付けるのは `src/api/index.ts`

この向きは lint（`vite.config.ts` の `layers`）で確かめている。逆向きの import は `pnpm check` で失敗する。

## 型は推論に任せる

バックエンド（`src/api`）で宣言した型は、Hono に渡す `Env`（`src/api/lib/auth.ts`）の 1 つだけ。戻り値の型、エラーのユニオン型、関数の型は書いていない。型注釈があるのは次の 3 種類だけ。

- 関数の引数: `input: z.infer<typeof XxxInput>`
- Hono に結び付けるところ: `RouteHandler<typeof route, Env>`・`createMiddleware<Env>`・`OpenAPIHono<Env>`
- 書き換えない集合: 認証ミドルウェアの `ReadonlySet<string>`（推論に任せると書き換えられる `Set<string>` になる）

| 何の型か     | どう決まるか                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| 関数の入力   | 関数ごとに zod の `XxxInput` を 1 つ書き、`z.infer<typeof XxxInput>` で受け取る。引数は必ず 1 つ（`input`）        |
| 関数の戻り値 | 書かない。返すオブジェクトに `as const` を付ける                                                                   |
| エラー       | `errors/` の関数が `{ type: '…' } as const` を返す。このリテラル型が service → usecase → handler へそのまま伝わる  |
| 失敗の一覧   | `safeTry` が、`yield*` した `Result` のエラーと `return err(…)` のエラーを集めて `ResultAsync<T, E1 \| E2>` にする |
| handler      | `RouteHandler<typeof route, Env>`。入力と応答の型は、`main.tsp` から生成したルートの定義から決まる                 |

```ts
// src/api/errors/index.ts
export const emailAlreadyRegistered = () => ({ type: 'EmailAlreadyRegistered' }) as const

// src/api/usecases/users.ts
export const createUser = (input: z.infer<typeof CreateUserInput>) =>
  safeTry(async function* () { … })

// エディターで createUser にカーソルを置くと、次の型が出る（どこにも書いていない）
// (input: …) => ResultAsync<
//   { readonly user: { … }; readonly accessToken: string; readonly refreshToken: string },
//   | { readonly type: 'EmailVerificationLinkRejected' }
//   | { readonly type: 'EmailAlreadyRegistered' }
//   | { readonly type: 'DatabaseError'; readonly cause: unknown }
// >
```

service の `createUser` は `UniqueConstraintError` も返すが、usecase の中で `EmailAlreadyRegistered` に変えているので、usecase の型には現れない。推論は `if` による絞り込みも追う。

## 関数型ドメインモデリングとの対応

本の考え方のうち、この構成（4 つの層、型は推論に任せる、入力は zod の `XxxInput`、依存は注入しない）に入れているものと、入れていないものがある。

### 採っているもの

| 本の考え方                                     | このアプリでの形                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 単純型（ただの `string` にしない）             | zod のブランド。`Email`・`UserId`・`HashedPassword`・`GithubId` など。関数の `XxxInput` に `z.string().brand<'Email'>()` と書くと、検証を通っていない文字列は渡せない                                                                                                                                                                  |
| 選択型（OR 型）                                | `type` で見分けるユニオン。domain の状態と判断は、`undefined` や `boolean` ではなく選択型で答える（一覧は[状態と判断を選択型で表す](#状態と判断を選択型で表す)）。エラーの値と、成功が 2 通りある usecase の結果も同じ形                                                                                                               |
| 不正な状態を表現できなくする                   | 外から来た値（DB の行、クエリと Cookie、プロバイダーの応答）は、ありえない組み合わせも書ける。domain がそれを選択型に直し、その場合に存在する値だけを持たせる。`accepted` だけが `code` を、`verified` だけが `email` を、`replaced` だけが `next` を、`open` だけが認証アプリの秘密を持つ。保存するパスワードは `HashedPassword` だけ |
| 段階が進んだことを型で表す                     | 次の手順に要る値は、その手順に進んでよい場合の答えが持っている。`callback.code` は `accepted` と分かるまで、`decision.user` は `logIn` と分かるまで、`link.email`（メールのリンクで確かめたアドレス）は `accepted` と分かるまで、次の関数に渡せない。`NewPassword` → `HashedPassword` も同じ                                           |
| ワークフローは関数（入力 → 結果か失敗）        | `usecases/`。1 操作 = 1 関数で、`XxxInput` を受け取り `ResultAsync<結果, 失敗>` を返す                                                                                                                                                                                                                                                 |
| 判断は純粋関数、I/O は端                       | 複数の事実を組み合わせる判断は `domain/` の純粋関数に置く。今の時刻も引数で渡す。usecase は「読む → 判断を呼ぶ → 答えの `type` を見て書く」の手順だけを持つ                                                                                                                                                                            |
| エラーは値（鉄道指向プログラミング）           | `Result<T, E>`。`E` に起こりうる失敗が並ぶ。ドメインのエラー・インフラのエラー・直せない不具合（例外）を分ける                                                                                                                                                                                                                         |
| 境界で検証し、内側は検証済みの値だけを受け取る | 値が入る門は 3 つ（リクエスト・検証済みの JWT・プロバイダーの応答）。出口では生成したスキーマで `parse` する                                                                                                                                                                                                                           |
| ドメインの言葉で名前を付ける                   | 状態・判断・エラーの名前。エラーは `EmailAlreadyRegistered`・`InvalidCredentials`・`SecondFactorLocked` のように、HTTP ではなくドメインの言葉で書く。どのステータスコードにするかは handler が決める                                                                                                                                   |

### 採っていないもの

- **型を先に書く**: 本では、ドメインの型とワークフローの関数型（`type PlaceOrder = …`）を先に書き、実装をそれに合わせる。このアプリは型を宣言しない。先に書くのは zod の `XxxInput`（説明付き）で、戻り値と失敗の型は実装から推論させている
- **依存を関数の引数で渡す**: 依存は注入しない。service は `db`（`src/api/infra`）と `env`（`src/data`）を、usecase は service を、import してそのまま使う（モジュールが 1 つだけの実体になる。他の 2 つの実装と同じ形）。差し替えずに確かめたい判断は、domain の純粋関数に出してある
- **ワークフローをドメインの言葉で名付ける**: usecase の名前は `signUp`・`logIn` ではなく、他の 2 つの実装と同じ `createUser`・`createSession`（API の操作の名前）

### 型で表す

```ts
// 単純型: 受け取る値のブランドを、関数の Input に書く（src/api/usecases/users.ts）
const CreateUserInput = z
  .object({
    token: z.string().brand<'EmailVerificationToken'>().meta({ … }),
    name: z.string().brand<'NewUserName'>().meta({ … }),
    password: z.string().brand<'NewPassword'>().meta({ … }),
    userAgent: z.string().optional().meta({ … }),
  })
  .readonly()
  .meta({ description: '登録を終えるための入力' })
```

ブランドを付けるのは、検証して値が生まれる門のスキーマだけ。DB から読んだ値、サーバーが作った ID、日時、定数には付けない（ラベルを貼るためだけの `.parse()` は書かない）。例外は `HashedPassword` で、ハッシュした結果を 1 回 `parse` している。内側の関数は、同じブランド名を自分の `XxxInput` に書いて受け取る（生成したスキーマは import しない）。

| 門                                                       | ブランド                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| リクエスト（`main.tsp` の `x-brand` → 生成したスキーマ） | `Email`・`NewUserName`・`NewPassword`・`Password`・`EmailVerificationToken`・`PasswordResetToken`・`TotpCode`・`SecondFactorCode`・`SecondFactorToken`・`RefreshToken`・`DeviceId`・`AuthorizationCode`・`OauthState`・`PkceVerifier` |
| 検証済みの JWT のクレーム（`services/jwt.ts`）           | `UserId`・`DeviceId`（`sid`）・`RefreshTokenId`                                                                                                                                                                                       |
| プロバイダーの応答（`services/github.ts`・`google.ts`）  | `GithubId`・`GoogleSub`・`Email`                                                                                                                                                                                                      |
| パスワードのハッシュ化（`services/passwords.ts`）        | `HashedPassword`                                                                                                                                                                                                                      |

64 文字の 16 進数というだけなら、登録のリンクと再設定のリンクのトークンは見分けが付かない。ブランドが違うので、一方をもう一方の関数に渡すと型エラーになる。

### 状態と判断を選択型で表す

domain のうち、状態に名前を付ける関数と判断をする関数は、選択型で答える。選択型は、いくつかの場合のうちのちょうど 1 つである値で、`type` がどの場合かを表し、その場合に存在する値だけを持つ。

| 流れ                     | 入ってくる事実                                                                       | domain の関数                            | 答え                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| メールのリンク（登録）   | DB の行（`undefined` = 知らないか、使用済み）、今の時刻                              | `readEmailVerificationLink`              | `accepted`（`email`）・`rejected`                                                               |
| メールのリンク（再設定） | 同じ                                                                                 | `readPasswordResetLink`                  | `accepted`（`userId`）・`rejected`                                                              |
| パスワードでのログイン   | ユーザー（DB の行。2 段階認証が有効かも分かる）、パスワードの照合の結果（`boolean`） | `readPasswordLoginDecision`              | 判断: `logIn`（`user`）・`askSecondFactor`（`userId`）・`refuse`                                |
| OAuth のコールバック     | クエリと Cookie（どれも無いことがある）                                              | `readOauthCallback`                      | `accepted`（`code`・`verifier`）・`rejected`                                                    |
| OAuth のログイン         | プロバイダーの応答（アドレスと「検証済み」が別の項目）                               | `makeGithubProfile`・`makeGoogleProfile` | プロフィール: `verified`（`name`・`email`）・`unverified`                                       |
|                          | プロフィール、その ID で登録済みのユーザー（DB の行）                                | `readOauthLoginDecision`                 | 判断: `logIn`（`user`）・`askSecondFactor`（`userId`）・`register`（`name`・`email`）・`refuse` |
| ログインの 1 段階目      | 1 段階目を通ったユーザー（2 段階認証が有効かも分かる）                               | `readFirstStepDecision`                  | 判断: `logIn`（`user`）・`askSecondFactor`（`userId`）                                          |
| 2 段階認証の設定         | DB の行（`undefined` = 始めていない）、今の時刻                                      | `readTotpSetup`                          | `pending`（`encryptedSecret`）・`none`                                                          |
| 2 段階目                 | DB の行（秘密・最後に使ったコード・間違えた時刻）、今の時刻、上限の設定              | `makeSecondFactorState`                  | 状態: `off`・`locked`（`retryAfter`）・`open`（`encryptedSecret`・`lastCounter`）               |
|                          | 入力されたコード                                                                     | `readSecondFactorCode`                   | `totp`・`recovery`（どちらも `code`）                                                           |
| リフレッシュ             | DB の行（`undefined`・`null` = 行が無い）                                            | `makeRefreshTokenState`                  | 状態: `loginEnded`・`forgotten`・`replaced`・`current`                                          |
|                          | 状態、今の時刻、有効期限の設定                                                       | `readRefreshDecision`                    | 判断: `revoked`・`expired`・`reuse`・`grace`・`rotate`                                          |

domain に置くのは、複数の事実を組み合わせる判断。事実が 1 つで、それがそのまま答えになるもの（登録のときに、同じアドレスの行があるか）は usecase に書いている。例外は `readFirstStepDecision` で、見る事実は 1 つでも、どのログインも従う規則なので 1 か所に置いている。有効期限・メールの文面・端末の名前を組み立てる関数（`makeRefreshTokenFamilyExpiry`・`makeEmailVerificationMail`・`makeDeviceName` など）は、答えによって次の手順が変わらないので、値をそのまま返す。

#### 答えの型は推論で決まる

答えの型は書いていない。`return` ごとに `as const` を付けたオブジェクトを返すと、TypeScript がその合併を戻り値の型にする。

```ts
// src/api/domain/oauth.ts
export const readOauthCallback = (input: z.infer<typeof ReadOauthCallbackInput>) => {
  const { code, state, expectedState, verifier } = input
  if (
    code === undefined ||
    state === undefined ||
    expectedState === undefined ||
    verifier === undefined
  ) {
    return { type: 'rejected' } as const
  }
  if (state !== expectedState) return { type: 'rejected' } as const
  return { type: 'accepted', code, verifier } as const
}

// 推論される戻り値の型（どこにも書いていない）
// | { readonly type: 'rejected'; readonly code?: never; readonly verifier?: never }
// | {
//     readonly type: 'accepted'
//     readonly code: string & z.$brand<'AuthorizationCode'>
//     readonly verifier: string & z.$brand<'PkceVerifier'>
//   }
```

入力では 4 つとも `undefined` がありうる。答えでは `accepted` だけが `code` と `verifier` を持ち、`rejected` のそれは `never`（値を入れられない）になる。`type` を確かめる前の `callback.code` は `undefined` かもしれない値なので、`code` が必須の `readGithubAccount` には渡せない。

#### 答えを受け取る関数は、同じ選択型を zod で書く

選択型を受け取る関数は、`XxxInput` に `z.discriminatedUnion` で同じ形を書く。前の関数の戻り値（推論）と次の関数の Input（zod）が合わなければ、2 つをつなぐ usecase が型エラーになる。

```ts
// src/api/domain/oauth.ts
const ReadOauthLoginDecisionInput = z
  .object({
    profile: z
      .discriminatedUnion('type', [
        z
          .object({
            type: z.literal('verified').meta({ … }),
            name: z.string().meta({ … }),
            email: z.string().brand<'Email'>().meta({ … }),
          })
          .readonly()
          .meta({ description: 'アカウントのアドレスを、プロバイダーが確認済み' }),
        z
          .object({ type: z.literal('unverified').meta({ … }) })
          .readonly()
          .meta({ description: 'アカウントに、プロバイダーが確認済みのアドレスが無い' }),
      ])
      .meta({ … }),
    registered: z
      .object({
        id: z.string().meta({ … }),
        name: z.string().meta({ … }),
        email: z.string().meta({ … }),
        totpEnabled: z.boolean().meta({ … }),
      })
      .readonly()
      .optional()
      .meta({ … }),
  })
  .readonly()
  .meta({ description: 'プロバイダーでのログインをどう扱うかを判断するための入力' })

export const readOauthLoginDecision = (input: z.infer<typeof ReadOauthLoginDecisionInput>) => {
  const { profile, registered } = input
  if (registered !== undefined) return readFirstStepDecision({ user: registered })
  if (profile.type === 'unverified') return { type: 'refuse' } as const
  return { type: 'register', name: profile.name, email: profile.email } as const
}
```

| その ID のユーザー | 2 段階認証 | プロフィール | 判断                                                          |
| ------------------ | ---------- | ------------ | ------------------------------------------------------------- |
| いる               | 無効       | どちらでも   | `logIn`（アドレスは後から変わりうるので、登録済みなら見ない） |
| いる               | 有効       | どちらでも   | `askSecondFactor`                                             |
| いない             | —          | `verified`   | `register`                                                    |
| いない             | —          | `unverified` | `refuse`（usecase が `EmailNotVerified` にする）              |

GitHub や Google でのログインは 1 段階目なので、2 段階認証が有効なユーザーは `logIn` にならない。この規則は `readFirstStepDecision` だけにあり、パスワードの判断（`readPasswordLoginDecision`）も、登録したばかりのユーザーも同じ関数を通る。

```ts
// src/api/domain/totp.ts
export const readFirstStepDecision = (input: z.infer<typeof ReadFirstStepDecisionInput>) => {
  const { user } = input
  if (user.totpEnabled) return { type: 'askSecondFactor', userId: user.id } as const
  return {
    type: 'logIn',
    user: { id: user.id, name: user.name, email: user.email, totpEnabled: false },
  } as const
}
```

`askSecondFactor` に `user` は無く、持っているのは 2 段階目を待つトークンを作るための `userId` だけ。

#### usecase は答えの type を見て進む

```ts
// src/api/usecases/oauth.ts
export const createGithubSession = (input: z.infer<typeof CreateGithubSessionInput>) =>
  safeTry(async function* () {
    const callback = OauthDomain.readOauthCallback({
      code: input.code,
      state: input.state,
      expectedState: input.expectedState,
      verifier: input.verifier,
    })
    if (callback.type === 'rejected') {
      return err(oauthCallbackRejected())
    }
    // ここから先の callback は accepted で、code と verifier がある
    const account = yield* GithubService.readGithubAccount({
      code: callback.code,
      verifier: callback.verifier,
      redirectUri: input.redirectUri,
    })
    const profile = OauthDomain.makeGithubProfile(account)
    const registered = yield* UserService.readUserByGithubId({ githubId: profile.githubId })
    const decision = OauthDomain.readOauthLoginDecision({ profile, registered })
    if (decision.type === 'refuse') {
      return err(emailNotVerified())
    }
    // register だけが、検証済みの email を持つ
    if (decision.type === 'register') {
      const taken = yield* UserService.readUserByEmail({ email: decision.email })
      if (taken !== undefined) {
        return err(emailAlreadyRegistered())
      }
      const created = await UserService.createGithubUser({
        githubId: profile.githubId,
        name: decision.name,
        email: decision.email,
      })
      // 同時に届いたコールバックが先に登録していたら、一意制約に当たる。そのユーザーを次で読む
      if (created.isErr() && created.error.type !== 'UniqueConstraintError') {
        return err(created.error)
      }
    }
    const user =
      registered ?? (yield* UserService.readUserByGithubId({ githubId: profile.githubId }))
    if (user === undefined) {
      return err(emailAlreadyRegistered())
    }
    // いま登録したユーザーについても、1 段階目の先は domain に聞く
    const login =
      decision.type === 'register' ? TotpDomain.readFirstStepDecision({ user }) : decision
    if (login.type === 'askSecondFactor') {
      const secondFactorToken = await JwtService.signSecondFactorToken({ userId: login.userId })
      return ok({ type: 'secondFactor', secondFactor: 'totp', secondFactorToken } as const)
    }
    // ここまで来た login は logIn で、login.user がある
    …
    return ok({ type: 'session', accessToken, refreshToken } as const)
  })
```

- `UserService.createGithubUser` の Input は `email` が必須で、その値を持つのは `register` の判断だけ。検証済みのアドレスが無いアカウントを登録する書き方は、型が通らない
- `askSecondFactor` の分岐を書き忘れると、`login.user` が無いかもしれない値になり、型エラーになる
- 同じアカウントの初めてのログインが同時に 2 つ届くと、後のほうは先に登録されたユーザーを読み直して使う。そのユーザーも `readFirstStepDecision` を通るので、セッションを発行するのは、どの道筋でも `logIn` と答えが出たユーザーだけになる
- 成功が 2 通りあるので、結果も選択型で返す。`accessToken` を持つのは `session` だけなので、2 段階目が残っているのに handler がログインの Cookie を付ける書き方は、型が通らない

#### 書けなくなるコード

次の書き方は、どれも `pnpm check` の型チェックで止まる。

```ts
// コールバックを確かめる前に、コードをトークンに交換する
GithubService.readGithubAccount({ code: callback.code, verifier: callback.verifier, redirectUri })

// 検証済みでないプロフィールに、アドレスを持たせる
OauthDomain.readOauthLoginDecision({ profile: { type: 'unverified', email }, registered })

// ログインしてよいと決まる前に、トークンを発行する
RefreshTokenService.createRefreshTokenFamily({
  userId: decision.user.id,
  userAgent: input.userAgent,
  now,
  familyExpiresAt,
  expiresAt,
})

// 置き換え済みなのに、次のトークンが無い状態を作る
RefreshTokenDomain.readRefreshDecision({
  now,
  maxAge,
  grace,
  state: { type: 'replaced', familyExpiresAt },
})

// DB の行を、状態に直さずに判断へ渡す
RefreshTokenDomain.readRefreshDecision({ now, maxAge, grace, state: family })

// メールのリンクが有効か確かめる前に、そのアドレスで登録する
UserService.createUser({ name, email: link.email, hashedPassword })

// 登録のリンクのトークンで、パスワードを再設定する
PasswordResetService.deletePasswordReset({ token: signup.token })

// ロックされているか確かめる前に、認証アプリのコードを照合する
TotpService.verifyTotpCode({ userId, encryptedSecret: state.encryptedSecret, code, now })

// 2 段階目が残っているかもしれないのに、ログインの Cookie を付ける
setCookie(c, ACCESS_TOKEN_COOKIE, result.accessToken, { … })
```

#### リフレッシュトークンの状態

リフレッシュトークンを受け取ったときの処理は、2 つの純粋関数に分けてある。

```
DB の行  →  makeRefreshTokenState  →  状態（4 つのどれか）  →  readRefreshDecision  →  判断（5 つのどれか）
```

| 状態         | 意味                                                                               | 持つ値                         |
| ------------ | ---------------------------------------------------------------------------------- | ------------------------------ |
| `loginEnded` | ログインが無い（ログアウト、退会、または再利用の検知で終わった）                   | 無い                           |
| `forgotten`  | ログインはあるが、このトークンの行はもう無い（置き換えられ、さらに置き換えられた） | `familyExpiresAt`              |
| `replaced`   | 次のトークンに置き換えられた                                                       | `familyExpiresAt`・`next`      |
| `current`    | そのログインの現役のトークンで、まだ使われていない                                 | `familyExpiresAt`・`expiresAt` |

DB の行は「無い」を `undefined` と `null` で表すので、起こらない組み合わせ（トークンの行が無いのに、次のトークンがある）も書ける。`makeRefreshTokenState` が行を 4 つの状態のどれかに直し、判断はその状態に対して書く。起こらない場合の分岐は、判断の側には出てこない。

```ts
// src/api/domain/refreshToken.ts
export const readRefreshDecision = (input: z.infer<typeof ReadRefreshDecisionInput>) => {
  const { state } = input
  const now = input.now.getTime()
  if (state.type === 'loginEnded') return { type: 'revoked' } as const
  // 期限に達したログインは、トークンがどうなっていても終わり。
  if (state.familyExpiresAt.getTime() <= now) return { type: 'expired' } as const
  if (state.type === 'forgotten') return { type: 'reuse' } as const
  if (state.type === 'replaced') {
    return now - state.next.createdAt.getTime() <= input.grace * 1000
      ? ({ type: 'grace', next: state.next } as const)
      : ({ type: 'reuse' } as const)
  }
  if (state.expiresAt.getTime() <= now) return { type: 'expired' } as const
  return {
    type: 'rotate',
    expiresAt: new Date(Math.min(now + input.maxAge * 1000, state.familyExpiresAt.getTime())),
  } as const
}
```

`state` は zod の `z.discriminatedUnion` で受け取っているので、`state.type` を確かめた後でないと、その状態の値には触れない（`replaced` と分かる前の `state.next` は型エラーになる）。

#### 2 段階目の状態

2 段階目のコードを確かめてよいかは、DB の行と今の時刻で決まる。`makeSecondFactorState` が、それを 3 つの状態のどれかに直す。

| 状態     | 意味                                               | 持つ値                                                               |
| -------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| `off`    | 2 段階認証を有効にしていない                       | 無い                                                                 |
| `locked` | 15 分以内に 5 回間違えた。正しいコードも確かめない | `retryAfter`（残り秒数）                                             |
| `open`   | コードを確かめてよい                               | `encryptedSecret`・`lastCounter`（最後に使ったコードの時間ステップ） |

認証アプリのコードの照合には秘密が要り、それを持つのは `open` だけ。ロックを見ずに照合する書き方は、型が通らない。

```ts
// src/api/usecases/secondFactors.ts（createSessionSecondFactor の途中。deleteTotp も同じ）
const factor = yield* UserTotpService.readSecondFactor({ userId: claims.userId })
const state = TotpDomain.makeSecondFactorState({
  factor,
  now,
  maxFailures: SECOND_FACTOR_MAX_FAILURES,
  lockSeconds: SECOND_FACTOR_LOCK_SECONDS,
})
if (state.type === 'off') {
  return err(twoStepVerificationOff())
}
if (state.type === 'locked') {
  return err(secondFactorLocked({ retryAfter: state.retryAfter }))
}
// コードを見る前に、試した回数として数える
const counted = yield* UserTotpService.createTotpFailure({ … })
if (!counted) {
  return err(secondFactorLocked({ retryAfter: SECOND_FACTOR_LOCK_SECONDS }))
}
```

状態は、行を読んだ瞬間のもの。同時に届いたリクエストは、どれも同じ行を読んで `open` になりうる。上限を守っているのは純粋関数ではなく DB の 1 文で、`createTotpFailure` は、件数が上限より少ないときだけ行を足す（`INSERT … SELECT`）。正しいコードが通ると、数えた行は消える。

#### 型では防いでいないもの

- **ID・トークン・日時の取り違え**: DB から読んだ値とサーバーが作った値にはブランドを付けていないので、`familyId` と `tokenId` を入れ替えても型エラーにならない。引数を名前付きのオブジェクト 1 つにして、取り違えにくくしている
- **domain を通さない近道**: 型は形しか見ないので、`{ type: 'logIn', user }` を usecase に直接書くことも、DB から読んだ行やリクエストの値を自分で絞り込んで次の関数へ渡すこともできる。domain の関数を通ったことまでは、型は示さない（示すには、答えにブランドを付けるための `parse` が要る）
- **アドレスが検証済みであること**: `Email` のブランドが表すのは形が正しいことだけ。プロバイダーが検証したことは、プロフィールの `verified` と判断の `register` が、リンクを開いて確かめたことは `readEmailVerificationLink` の `accepted` が表す
- **2 段階目を飛ばすこと**: `askSecondFactor` に `user` は無いが、`userId` はある。それをそのまま `signAccessToken` に渡しても、型エラーにならない
- **リカバリーコードとロック**: リカバリーコードは DB の行と比べるので、照合に秘密が要らない。ロックを確かめずに `deleteRecoveryCode` を呼んでも、型エラーにならない
- **手順の順番**: 「コードを見る前に数える」「通ったコードを記録する」といった順番は、型に現れない。破っても気付けるのは、API を通して確かめたときだけ（[E2E](../../e2e/README.md) が確かめている）

### usecase

usecase は「入力を受け取り、結果か失敗を返す関数」。service と domain を上から順に呼ぶ。

```ts
// src/api/usecases/users.ts
export const createUser = (input: z.infer<typeof CreateUserInput>) =>
  safeTry(async function* () {
    const now = new Date()
    const tmp = yield* UserTmpService.readUserTmp({ token: input.token })
    const link = MailedLinkDomain.readEmailVerificationLink({ tmp, now })
    if (link.type === 'rejected') {
      return err(emailVerificationLinkRejected())
    }
    const hashedPassword = await PasswordService.hashPassword({ password: input.password })
    const created = await UserService.createUser({
      name: input.name,
      email: link.email,
      hashedPassword,
    })
    if (created.isErr()) {
      // メールを送ってからリンクを開くまでの間に、同じアドレスが登録された
      if (created.error.type === 'UniqueConstraintError') {
        return err(emailAlreadyRegistered())
      }
      return err(created.error)
    }
    const user = created.value
    const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
      now,
      maxAge: REFRESH_TOKEN_MAX_AGE,
      familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
    })
    const family = yield* RefreshTokenService.createRefreshTokenFamily({
      userId: user.id,
      userAgent: input.userAgent,
      now,
      familyExpiresAt: expiry.familyExpiresAt,
      expiresAt: expiry.expiresAt,
    })
    const accessToken = await JwtService.signAccessToken({
      userId: user.id,
      deviceId: family.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: user.id,
      familyId: family.familyId,
      tokenId: family.tokenId,
      issuedAt: family.createdAt,
      expiresAt: family.expiresAt,
    })
    return ok({ user, accessToken, refreshToken } as const)
  })
```

行の先頭で、その行が失敗しうるかが分かる。

| 書き方                                   | 意味                                                                                                                                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `yield* Service.f(…)`                    | 失敗しうる。失敗したら usecase はそこで終わり、その失敗が usecase の結果になる                                                                                                                                     |
| `await Service.f(…)` の後に `.isErr()`   | 失敗しうる。失敗を値として受け取り、ここで分岐する（一意制約を「登録済み」に読み替えるなど）                                                                                                                       |
| `await Service.f(…)`（`Promise` を返す） | 呼び出し側が扱う失敗は無い。署名、パスワードのハッシュ化、認可 URL の作成、認証アプリのコードの照合（違えば `undefined`）は `Result` にしていない。`User-Agent` の読み取りは待つものも無いので、`await` も付かない |
| `Domain.f(…)`                            | 純粋な判断。`await` も `yield*` も付かない。答えの `type` を見て次へ進む                                                                                                                                           |

| usecase                                                  | 呼ぶところ                                    | 失敗                                                                                                                       |
| -------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `createEmailVerification`                                | `POST /api/email-verifications`（応答のあと） | `TooManyMails`・`MailError`・`DatabaseError`                                                                               |
| `createUser`                                             | `POST /api/users`                             | `EmailVerificationLinkRejected`・`EmailAlreadyRegistered`・`DatabaseError`                                                 |
| `createPasswordReset`                                    | `POST /api/password-resets`（応答のあと）     | `TooManyMails`・`MailError`・`DatabaseError`                                                                               |
| `updatePassword`                                         | `PUT /api/password`                           | `PasswordResetLinkRejected`・`DatabaseError`                                                                               |
| `createSession`                                          | `POST /api/session`                           | `TooManyLoginAttempts`・`InvalidCredentials`・`DatabaseError`                                                              |
| `createSessionSecondFactor`                              | `POST /api/session/second-factor`             | `InvalidToken`・`UserNotFound`・`TwoStepVerificationOff`・`InvalidSecondFactorCode`・`SecondFactorLocked`・`DatabaseError` |
| `refreshSession`                                         | 認証ミドルウェア（リフレッシュ）              | `InvalidToken`・`RefreshTokenReused`・`DatabaseError`                                                                      |
| `deleteSession`                                          | `DELETE /api/session`                         | `DatabaseError`                                                                                                            |
| `readMe`                                                 | `GET /api/me`                                 | `UserNotFound`・`DatabaseError`                                                                                            |
| `deleteMe`                                               | `DELETE /api/me`                              | `DatabaseError`                                                                                                            |
| `readDevices`                                            | `GET /api/me/devices`                         | `DatabaseError`                                                                                                            |
| `deleteDevice`                                           | `DELETE /api/me/devices/{id}`                 | `DatabaseError`                                                                                                            |
| `deleteOtherDevices`                                     | `DELETE /api/me/devices`                      | `DatabaseError`                                                                                                            |
| `createTotp`                                             | `POST /api/me/totp`                           | `UserNotFound`・`TwoStepVerificationAlreadyOn`・`DatabaseError`                                                            |
| `updateTotp`                                             | `PUT /api/me/totp`                            | `TotpSetupNotFound`・`InvalidSecondFactorCode`・`TwoStepVerificationAlreadyOn`・`DatabaseError`                            |
| `deleteTotp`                                             | `DELETE /api/me/totp`                         | `TwoStepVerificationOff`・`InvalidSecondFactorCode`・`SecondFactorLocked`・`DatabaseError`                                 |
| `createGithubAuthorization`・`createGoogleAuthorization` | `GET /api/oauth/{provider}`                   | 無い（`Promise` を返す）                                                                                                   |
| `createGithubSession`・`createGoogleSession`             | `GET /api/oauth/{provider}/callback`          | `OauthCallbackRejected`・`EmailNotVerified`・`EmailAlreadyRegistered`・`OauthProviderError`・`DatabaseError`               |
| `readJwks`                                               | `GET /api/.well-known/jwks.json`              | 無い（値をそのまま返す）                                                                                                   |
| `deleteStaleRows`                                        | 1 日 1 回（Cron Triggers）                    | `DatabaseError`                                                                                                            |

成功が 2 通りある usecase は、結果も選択型で返す。

| usecase                                      | 結果                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `createSession`                              | `session`（`user`・`accessToken`・`refreshToken`）・`secondFactor`（`secondFactorToken`） |
| `createGithubSession`・`createGoogleSession` | `session`（`accessToken`・`refreshToken`）・`secondFactor`（`secondFactorToken`）         |
| `updatePassword`                             | `noticeSent`・`noticeNotSent`（`cause`）                                                  |

`updatePassword` は、パスワードを変えたあとで本人にお知らせのメールを送る。送れなくてもパスワードはもう変わっているので、失敗（`err`）ではなく結果の 1 つ（`noticeNotSent`）にして、handler がログに残す。

GitHub と Google のログインは共通化せず、同じ形の usecase を 2 つ書いている（他の 2 つの実装と同じ）。

## neverthrow でのエラー処理

失敗は例外ではなく、戻り値の型に現れる値で返す。同期の関数は `Result<T, E>`、非同期の関数は `ResultAsync<T, E>`。エラーは `type` を持つただのオブジェクトで、作る関数を `src/api/errors/index.ts` に並べてある。

```ts
// service: 例外を投げる呼び出しを、その場で Result に変える（src/api/services/users.ts）
export const readUserByEmail = (input: z.infer<typeof ReadUserByEmailInput>) =>
  safeTry(async function* () {
    const rows = yield* ResultAsync.fromPromise(
      db
        .select({ id: userEmail.userId })
        .from(userEmail)
        .where(eq(userEmail.email, input.email))
        .limit(1),
      (cause) => databaseError({ cause }),
    )
    return ok(rows.at(0))
  })

// handler: 成功と失敗の両方を応答に変える（src/api/handlers/users.ts）
export const postUsersRouteHandler: RouteHandler<typeof postUsersRoute, Env> = (c) => {
  const data = c.req.valid('json')
  return UserUseCase.createUser({
    token: data.token,
    name: data.name,
    password: data.password,
  }).match(
    (session) => {
      setCookie(c, ACCESS_TOKEN_COOKIE, session.accessToken, { … })
      setCookie(c, REFRESH_TOKEN_COOKIE, session.refreshToken, { … })
      return c.json(UserSchema.parse(session.user), 201, { 'Cache-Control': 'no-store' })
    },
    (error) => {
      switch (error.type) {
        case 'EmailVerificationLinkRejected':
          return c.json({ … }, 401, { 'Content-Type': 'application/problem+json' })
        case 'EmailAlreadyRegistered':
          return c.json({ … }, 409, { 'Content-Type': 'application/problem+json' })
        case 'DatabaseError':
          return c.json({ … }, 500, { 'Content-Type': 'application/problem+json' })
      }
    },
  )
}
```

handler の `switch` には `default` を書かない。usecase が返すエラーを増やすと、対応する `case` を書くまで型エラーになる。

### 書き方の約束

- **上から読める形で書く**: `Result` を返す関数は `safeTry(async function* () { … })` の中に書き、`yield*` で値を取り出す。`Err` ならそこで止まり、その `Err` が戻り値になる
- **つなぐ書き方は使わない**: `andThen`・`orElse`・`mapErr`・`map` を並べない。分岐は `if` で書く
- **失敗から立て直すときは、値として受け取る**: `const created = await UserService.createUser(…)` と `if (created.isErr())` で分ける（上の `createUser`）
- **失敗しない関数は `Result` にしない**: `Promise` か値をそのまま返す。`yield*` が付く行だけが、失敗しうる行になる
- **関数の形は 1 つ**: usecase・service・domain の関数は `export const f = (input: z.infer<typeof FInput>) => …`。`FInput` と関数を 1 組にして並べる
- **ヘルパー関数は作らない**: `src/` に書く関数は、層の入り口（handler・middleware・usecase・service・domain）と、失敗を作る関数（`errors/`）、画面の部品だけ。同じ手順が 2 か所に出てきても切り出さず、その場に書く（2 段階目のコードの確認は、`createSessionSecondFactor` と `deleteTotp` の両方に書いてある）
- **handler の入力は 1 つの `data`**: `const data = c.req.valid('json')`。本文と Cookie の両方を使うときは、`{ ...c.req.valid('json'), ...c.req.valid('cookie') }` で 1 つにまとめる。Cookie の設定と problem の本文は、handler にそのまま書く
- **応答のあとに続く仕事も `.match()` で終える**: メールを送る 2 つの handler は、usecase を `waitUntil` に渡して、終わるのを待たずに 202 を返す。登録済みかどうかが、応答の内容にも時間にも出ない。失敗は `.match()` のエラー側でログに出す
- **ログを出すのは端だけ**: usecase は値を返すだけで、ログには書かない。何を残すかは handler と middleware が決める（リフレッシュトークンの再利用は、エラーの値が `userId` と `familyId` を運ぶ）
- **例外にするのは、直しようのない不具合だけ**: 起動時の環境変数の検証、SHA-256 が使えない実行環境、復号できない認証アプリの秘密（鍵が変わったか、別のユーザーの行に付け替えられた）。`src/api` に `try` / `catch` は無く、想定外の例外は `app.onError` が 500 にする
- **`ResultAsync` を捨てない**: `await` も `yield*` もしていない `ResultAsync` は、lint（`typescript/no-floating-promises`）がエラーにする

### エラーと応答

| エラー                                                       | 出どころ                                                                        | 応答                                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `EmailVerificationLinkRejected`・`PasswordResetLinkRejected` | usecase（`createUser`・`updatePassword`）                                       | 401（知らないリンク・使用済み・期限切れのどれかは返さない）                                                                             |
| `EmailAlreadyRegistered`                                     | usecase                                                                         | 409。OAuth のコールバックでは `/?error=oauth` へリダイレクト                                                                            |
| `InvalidCredentials`                                         | usecase（`createSession`）                                                      | 401（アドレスとパスワードのどちらが違うかは返さない）                                                                                   |
| `TooManyLoginAttempts`                                       | usecase（`createSession`）                                                      | 429。`Retry-After` に 60 秒を入れる                                                                                                     |
| `InvalidSecondFactorCode`                                    | usecase（2 段階目・設定の確認・解除）                                           | ログインの 2 段階目では 401、ログイン中の操作（`/api/me/totp`）では 403                                                                 |
| `SecondFactorLocked`                                         | usecase（2 段階目・解除）                                                       | 429。`Retry-After` に残り秒数を入れる                                                                                                   |
| `TwoStepVerificationOff`                                     | usecase（2 段階目・解除）                                                       | ログインの 2 段階目では 401（途中で無効にされたので、最初からやり直す）、解除では 409                                                   |
| `TwoStepVerificationAlreadyOn`・`TotpSetupNotFound`          | usecase（設定の開始・確認）                                                     | 409                                                                                                                                     |
| `UserNotFound`                                               | usecase（`readMe`・`createTotp`・`createSessionSecondFactor`）                  | 401（退会済み）。ログイン中の操作では Cookie も消す                                                                                     |
| `InvalidToken`                                               | service（JWT の検証）・usecase（`refreshSession`・`createSessionSecondFactor`） | ミドルウェアが 401 にして Cookie を消す。2 段階目では 401（1 段階目からやり直す）。ログアウトでは「終わらせるログインが無い」として 204 |
| `RefreshTokenReused`                                         | usecase（`refreshSession`）                                                     | ミドルウェアが 401 にして Cookie を消し、警告をログに出す。そのログインは終わっている                                                   |
| `OauthCallbackRejected`・`EmailNotVerified`                  | usecase（`createGithubSession` など）                                           | `/?error=oauth` へリダイレクト                                                                                                          |
| `OauthProviderError`                                         | service（GitHub / Google の応答）                                               | `/?error=oauth` へリダイレクトし、状態コードと本文をログに出す                                                                          |
| `MailError`                                                  | service（Resend の応答）                                                        | 応答には出ない。登録と再設定のメールでは 202 をもう返していて、変更のお知らせでは `noticeNotSent` になる。どちらも原因をログに出す      |
| `TooManyMails`                                               | usecase（`createEmailVerification`・`createPasswordReset`）                     | 応答には出ない（202 をもう返している）。メールは送らず、警告をログに出す                                                                |
| `UniqueConstraintError`・`ForeignKeyConstraintError`         | service（D1 の一意制約・外部キー制約）                                          | handler には届かない。usecase がドメインのエラーか読み直しに変える                                                                      |
| `DatabaseError`                                              | service                                                                         | 500（原因をログに出す）。応答のあとの仕事では、ログに出すだけ。日次の処理では、ログに出してから投げ、失敗として残す                     |
| 入力の検証の失敗                                             | `defaultHook`（生成したスキーマ）                                               | 422                                                                                                                                     |
| 想定外の例外                                                 | —                                                                               | `app.onError` が 500 にする                                                                                                             |

API が返すエラーの応答は RFC 9457 の problem details（`application/problem+json`）。`hono/csrf` が止めたリクエストだけは、本文が `Forbidden` の 403 になる。

### 3 つの実装の違い

層と、usecase・service の関数名は同じ。違うのは、失敗の運び方と、domain の書き方。

| 観点                 | 素の TypeScript                                                                      | Effect                                                                               | neverthrow（このアプリ）                                                         |
| -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| 失敗の表し方         | `throw new XxxError()`                                                               | `Schema.TaggedError` を値として返す                                                  | `type` を持つオブジェクトを `err()` で返す                                       |
| エラーの名前         | `ConflictError`・`UnauthorizedError`                                                 | `ConflictError`・`UnauthorizedError`                                                 | `EmailAlreadyRegistered`・`InvalidCredentials` など（ドメインの言葉）            |
| 関数が何で失敗するか | 型に現れない                                                                         | `Effect<A, E>` の `E`                                                                | `Result<T, E>` の `E`                                                            |
| 手順の書き方         | `async` / `await`                                                                    | `Effect.fn` と `yield*`                                                              | `safeTry` と `yield*`。失敗しない呼び出しは `await`                              |
| 見分け方             | `instanceof`                                                                         | `Match.tag`                                                                          | `switch (error.type)`                                                            |
| 対応漏れ             | 気づけない（`app.onError` で 500 になる）                                            | `Match.exhaustive` が型エラーにする                                                  | `default` の無い `switch` が型エラーにする                                       |
| 実行するところ       | そのまま `await`                                                                     | handler の `Effect.runPromise`                                                       | `ResultAsync` は `PromiseLike`。handler が `.match()` を返す                     |
| domain の答え        | 値か `undefined`。選択型は、リフレッシュの判断と、2 段階目のコードの種類・ロックだけ | 値か `undefined`。選択型は、リフレッシュの判断と、2 段階目のコードの種類・ロックだけ | 状態と判断はすべて選択型。ログインしてよいか、2 段階目が要るかも domain が決める |
| メールのリンクの期限 | service の SQL（期限内の行だけを読む）                                               | service の SQL（期限内の行だけを読む）                                               | domain（読んだ行を、今の時刻と比べる）                                           |

## 画面のスタイル

スタイルは [StyleX](https://stylexjs.com/) で書く。`stylex.create()` に書いたスタイルをビルド時に読み取り、1 宣言 = 1 クラスの CSS にする。実行時に CSS を作る処理は無く、コンポーネントに残るのはクラス名の組み合わせだけ。見た目は 3 アプリで同じで、違うのは書き方だけ（素の版は [Panda CSS](../zod-openapi-hono-auth/README.md#画面のスタイル)、Effect 版は [Tailwind CSS](../zod-openapi-hono-auth-effect/README.md#画面のスタイル)）。

```tsx
import * as stylex from '@stylexjs/stylex'

import { colors, font } from '@/styles/tokens.stylex'

const styles = stylex.create({
  title: {
    fontSize: font.xl,
    fontWeight: 700,
    lineHeight: 1.25,
  },
  email: {
    color: colors.textMuted,
    overflowWrap: 'anywhere',
  },
})

;<h1 {...stylex.props(styles.title)}>ようこそ、{props.name} さん</h1>
```

- `vite.config.ts`: `@stylexjs/unplugin` の `stylex.vite()`。React のプラグインより前に置く
- `src/styles/tokens.stylex.ts`: デザイントークン。色は `stylex.defineVars()`（CSS 変数）で、`@media (prefers-color-scheme: dark)` のときの値も一緒に書く。余白・角丸・文字は `stylex.defineConsts()`（ビルド時に値が埋め込まれる定数）。`stylex.create()` がファイルの外から受け取れる値は、`.stylex.ts` の export だけ
- `src/style.css`: `body` などの要素に対するリセット。`@layer reset` に入れ、`useCSSLayers: { before: ['reset'] }` で StyleX の層より前に並べる。セレクターの詳細度に関係なく、StyleX で書いたスタイルが必ず勝つ
- `src/components/button.tsx`: バリアントは専用の API ではなく、`styles[variant]` というオブジェクトの参照。`stylex.props()` は後ろに渡したスタイルを優先するので、バリアントには `base` との差分だけを書く
- 状態と条件は、プロパティの値に書く: `opacity: { default: 1, ':disabled': 0.5 }`、`':hover': { default: null, '@media (hover: hover)': colors.accentHover }`
- 画面をまたぐ入れ物は部品にしてある: `Card`（どの画面にも 1 つある `<main>`）、`Section`（カードの中の、見出しが付いた枠）。フォームの中の余白と文字は、使うファイルの `stylex.create()` に書く
- 画面の中のリンク（`PageLink`）は、TanStack Router の `Link` に `Button` と同じスタイルを当てたもの。`to` には、存在するルートしか渡せない
- トーストは react-hot-toast のキューとタイマーをそのまま使い、見た目だけを `src/components/toaster.tsx` で StyleX に置き換えている（トークンとダークモードに揃えるため）。退会の確認もトーストで行う
- 配色はライト / ダークの両方で、文字は 4.5:1 以上、入力欄やボタンの枠は 3:1 以上のコントラストにしている
- lint: `@stylexjs/eslint-plugin` を oxlint の JS プラグインとして読み込んでいる。存在しないプロパティ、使っていないスタイル、`margin: '0 auto'` のような複数値の一括指定、`className` との併用を `pnpm check` で止める。プロパティの並び順（`sort-keys`）は `vp lint --fix` で揃う

画面の動きは Effect 版と同じ。

- アクセストークン・リフレッシュトークン・2 段階目を待つトークンは `HttpOnly` Cookie で、扱うコードは画面に無い。ログインしているかどうかは `GET /api/me` の応答で決まる
- 画面が読むトークンは、メールのリンクに付いた 1 回限りのものだけ。`/signup` と `/reset-password` が URL の `#` 以降から読み、リクエストの本文で 1 回送る
- 認証アプリの秘密とリカバリーコードは、画面を閉じると消える（どこにも保存しない）。QR コードは `<img>` の SVG で、配色に関係なく白地に黒で描く。暗いカードの上でも読み取れるように、周りの余白も規格どおり 4 モジュール分取っている

## テスト

| 種類 | コマンド    | 確かめること                                                                                                                                                                                                                                                                                                                                          |
| ---- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 単体 | `pnpm test` | `src/api/domain` の純粋関数: メールの文面、メールのリンクの判断（知らないか使用済み・期限）、パスワードでのログインの判断、OAuth のコールバックの照合・プロフィール・ログインの判断、1 段階目を通ったあとの判断、2 段階認証の設定・2 段階目の状態（ロック）・コードの種類、リフレッシュトークンの期限・状態・判断（取り替え・猶予・再利用・期限切れ） |

- 単体テストは domain だけに置く。分岐は domain の純粋関数に寄せてあり、時刻も引数で渡すので、モックは要らない
- domain は `Result` ではなく選択型の値をそのまま返すので、`expect(…).toStrictEqual({ type: 'rotate', expiresAt: … })` のように値で比べる。判断のテストは、状態ごとに書く（DB の行の形を知らなくてよい）
- domain 以外の層と画面は、E2E が確かめる。3 アプリ共通で、リポジトリ直下の [`e2e/`](../../e2e/README.md) にある（直下で `pnpm e2e`）。カバレッジは画面と Worker の `src/` を合わせて 100%
- 同時に届いたコードを上限で止めること（[2 段階目の状態](#2-段階目の状態)）のように、DB が守っている決まりや、[型では防いでいないもの](#型では防いでいないもの)に挙げた手順の順番は、単体テストではなく E2E で確かめている

## 含めていないもの

- Effect 版の README「[含めていないもの](../zod-openapi-hono-auth-effect/README.md#含めていないもの)」と同じもの（IP アドレスごとの回数制限、漏れたパスワードとの照合、リカバリーコードの再発行、端末をログアウトさせる前の再認証、ログイン中のパスワード変更、セキュリティヘッダーなど）
- Effect 版にある `main.tsp` の lint（typespeclint）と、独自の lint ルール（`lint/`）。このアプリの lint は、oxlint の既定のルールと、上に書いた層の向き・StyleX・`ResultAsync` のルールだけ。`XxxInput` の `.meta()`、TSDoc の図、戻り値の型を書かないことは Effect 版の書き方に合わせているが、lint では確かめていない

## 参考

- [関数型ドメインモデリング ドメイン駆動設計と F# でソフトウェアの複雑さに立ち向かおう](https://www.amazon.co.jp/dp/4048931164)（Scott Wlaschin 著）: 型でドメインを表すこと、判断を純粋関数にすること、エラーを値として扱うこと
- [neverthrow](https://github.com/supermacro/neverthrow): `Result` / `ResultAsync` と `safeTry`
- [StyleX](https://stylexjs.com/): `stylex.create`・`stylex.props`・`defineVars`・`defineConsts`
- [resend-local](https://github.com/y-hiraoka/resend-local): Resend の API をローカルで代わりに受けるサーバー。送ったメールをダッシュボードで読める
- [jose](https://github.com/panva/jose) / [otpauth](https://github.com/hectorm/otpauth) / [uqr](https://github.com/unjs/uqr) / [bowser](https://github.com/bowser-js/bowser): JWT の署名・検証と暗号化 / 認証アプリのコードの生成・照合 / QR コードの生成 / `User-Agent` の読み取り
- [Effect 版の README](../zod-openapi-hono-auth-effect/README.md): トークンの扱い、メールと 2 段階認証の流れ、OAuth の登録、DB の設計
