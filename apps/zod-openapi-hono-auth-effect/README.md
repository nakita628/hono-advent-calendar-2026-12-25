# zod-openapi-hono-auth-effect

メールアドレスとパスワード / GitHub / Google でログインし、JWT のアクセストークンとリフレッシュトークンで認証する。登録とパスワードの再設定はメールのリンクを通し、ログインには 2 段階認証（認証アプリのコード）を足せる。エラー処理は [Effect](https://effect.website) で書いている。

どの方法でログインしても、発行するものは同じ（アクセストークンとリフレッシュトークン。どちらも `HttpOnly` Cookie）。トークンを扱うのはサーバーだけで、画面の JavaScript はトークンを持たない。

| できること         | 流れ                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| 登録               | メールアドレスを入力 → 届いたリンクを開いて、名前とパスワードを決める                  |
| ログイン           | パスワード / GitHub / Google。2 段階認証が有効なら、続けて認証アプリのコードを入力する |
| パスワードの再設定 | メールアドレスを入力 → 届いたリンクを開いて、新しいパスワードを決める                  |
| 2 段階認証         | QR コードを認証アプリで読み取って有効にする（TOTP）。リカバリーコードを 10 個発行する  |
| 退会               | ログイン情報とメールアドレスを消す                                                     |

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

- `http://localhost:8787` で開く。redirect_uri とメールのリンクはリクエストの origin から作り、Cookie は `Secure` なので、LAN の IP（`http://192.168.x.x:8787` など）ではログインできない
- 登録とパスワードの再設定はメールを通す。届いたメールは `http://localhost:8005/dashboard/emails` で読む（「[メール](#メール)」を参照）。`pnpm mail` を起動していないと、API は 202 を返すがメールは届かず、サーバーのログに `メールエラー` が出る
- ローカルの確認は Chrome 系で行っている。Safari は `http://localhost` で `Secure` な Cookie を保存しないバージョンがある（[WebKit Bug 232088](https://bugs.webkit.org/show_bug.cgi?id=232088)）
- GitHub / Google を試さない場合も、4 つの値は空にできない（起動時に検証している）。適当な文字列を入れれば、パスワードでのログインは動く

| コマンド              | 何をするか                                                                             |
| --------------------- | -------------------------------------------------------------------------------------- |
| `pnpm check`          | フォーマット + lint + 型チェック（Vite+。設定は `vite.config.ts` と `lint/`）          |
| `pnpm lint:tsp`       | `main.tsp` の lint（[typespeclint](https://www.npmjs.com/package/typespeclint)）       |
| `pnpm format:tsp`     | `main.tsp` の整形                                                                      |
| `pnpm test`           | 単体テスト（Vitest。`src/api/domain` の純粋関数だけ）                                  |
| `pnpm takibi`         | `main.tsp` から `src/api/routes`・`src/lib/client.ts`・`src/hooks`・`api.md`           |
| `pnpm hekireki`       | `schema.prisma` から `src/db/schema.ts`（Drizzle）と `ER.png`                          |
| `pnpm keygen`         | 署名鍵と、2 段階認証の秘密を暗号化する鍵を作る（`.env` に足す 3 行を出力する）         |
| `pnpm mail`           | [resend-local](https://github.com/y-hiraoka/resend-local) を起動する（メールの受け皿） |
| `pnpm build`          | Worker と画面をビルドする                                                              |
| `pnpm remote:migrate` | 本番の D1 にマイグレーションを適用                                                     |
| `pnpm e2e`            | Playwright。`e2e/` は以前の設計のままで、今は通らない（「[テスト](#テスト)」を参照）   |

## 環境変数

`.env`（ローカル）に置く。本番は `cf deploy --secrets-file <ファイル>` で渡す。起動時に `src/data/env.ts` が検証し、足りない・壊れている・鍵の組が合わないときは、その場で落とす。

| 名前                                        | 用途                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `JWT_PRIVATE_KEY`                           | 3 種類のトークンに署名する Ed25519 の秘密鍵（JWK の JSON 文字列）。外に出さない                              |
| `JWT_PUBLIC_KEYS`                           | トークンを検証する公開鍵のセット（JWK Set の JSON 文字列）。`/api/.well-known/jwks.json` で配る              |
| `TOTP_ENCRYPTION_KEY`                       | 2 段階認証の秘密を暗号化して保存するための AES-256 の鍵（base64url で 43 文字）。外に出さない                |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub ログイン。コールバックは `<origin>/api/oauth/github/callback`                                         |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google ログイン。リダイレクト URI は `<origin>/api/oauth/google/callback`                                    |
| `RESEND_API_KEY`                            | [Resend](https://resend.com) の API キー（`re_` で始まる）。resend-local は `re_` で始まれば何でも受け付ける |
| `RESEND_BASE_URL`                           | メールの送り先。ローカルは `http://localhost:8005`（resend-local）、本番は `https://api.resend.com`          |
| `MAIL_FROM`                                 | メールの差出人。本番は Resend で確認済みのドメインのアドレスにする                                           |

署名鍵を入れ替える手順（止めずに入れ替えられるよう、公開鍵は複数持てる）:

1. `pnpm keygen` で新しい鍵を作る
2. `JWT_PUBLIC_KEYS` の `keys` に新旧 2 件を並べてデプロイする（`kid` は鍵ごとに別の値）
3. `JWT_PRIVATE_KEY` を新しい鍵にしてデプロイする
4. 古い鍵で署名したリフレッシュトークンが切れたら（最長 7 日後）、古い公開鍵を外す。早く外すと、その間に一度も更新していないログインは切れる

`TOTP_ENCRYPTION_KEY` は入れ替えの仕組みを持たない。値を変えると、保存済みの秘密を復号できなくなる（認証アプリのコードの確認は 500 になり、そのユーザーはリカバリーコードでログインして設定し直すことになる）。

`cloudflare.config.ts` の D1 の `id`（`0000…`）は仮の値。デプロイするときは、作成した D1 の ID に差し替える（`package.json` の `local:migrate` / `remote:migrate` も同じ ID を使っている）。

## メール

送信は Resend の公式 SDK（[`resend`](https://www.npmjs.com/package/resend)）で行う。送り先は `RESEND_BASE_URL` で決まるので、コードを変えずにローカルと本番を切り替えられる。

|          | `RESEND_BASE_URL`        | メールの行き先                                                              |
| -------- | ------------------------ | --------------------------------------------------------------------------- |
| ローカル | `http://localhost:8005`  | [resend-local](https://github.com/y-hiraoka/resend-local)。実際には送らない |
| 本番     | `https://api.resend.com` | Resend が相手のメールボックスに送る                                         |

- **resend-local**: Resend の API の代わりをするサーバー。`pnpm mail` で起動し、受け取ったメールを `http://localhost:8005/dashboard/emails` に並べる。依存には入れず、`pnpm dlx resend-local@0.0.7` で起動している（`HOSTNAME=0.0.0.0` は、Dev Container などコンテナの中でも `localhost` から届くようにするため）
- **メールは 4 種類**: 登録のリンク、登録済みのお知らせ、パスワード再設定のリンク、パスワードを変更したお知らせ。文面は `src/api/domain/mail.ts` の純粋関数が、テキストと HTML の両方を作る
- **リンクの origin**: リクエストの origin から作る（OAuth の redirect_uri と同じ）。Cloudflare Workers には、この Worker に割り当てたホスト名（カスタムドメイン・ルート・workers.dev）宛てのリクエストしか届かないので、`Host` ヘッダーを偽ってリンク先を別のサイトに変えることはできない。任意の `Host` を通すプロキシの後ろに置くなら、origin は設定から読む形に変える
- **トークンは URL のフラグメントに入れる**: リンクは `/signup#token=…` / `/reset-password#token=…`。`#` 以降はサーバーに送られないので、アクセスログ・`Referer`・CDN のログにトークンが残らない。画面が読み取って、リクエストの本文で送る
- **失敗の扱い**: 送信は 10 秒で打ち切る。失敗は `MailError` としてログに出す

## OAuth の登録

redirect_uri はリクエストの origin から作る。ブラウザで開く URL と、下の登録値のホスト・ポートを一致させる。

### GitHub

OAuth App（Settings → Developer settings → OAuth Apps）と GitHub App のどちらでも動く。

| 項目                                                       | ローカル                                          | 本番                                                 |
| ---------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------- |
| Homepage URL                                               | `http://localhost:8787`                           | `https://<本番のドメイン>`                           |
| Authorization callback URL（GitHub App では Callback URL） | `http://localhost:8787/api/oauth/github/callback` | `https://<本番のドメイン>/api/oauth/github/callback` |

- ログイン時に `GET /user`（ID・ユーザー名・表示名）と `GET /user/emails`（確認済みのプライマリのメールアドレス）を読む
- OAuth App は設定不要（認可リクエストでスコープ `read:user user:email` を要求している）
- GitHub App は Permissions & events → Account permissions → **Email addresses: Read-only** が要る。付け忘れるとログインは `/?error=oauth` になり、サーバーのログに `GET /user/emails: 403` と出る
- `GITHUB_CLIENT_ID` には App ID（数字）ではなく Client ID を入れる

### Google

Google Cloud Console → API とサービス → 認証情報 → OAuth クライアント ID（種類: ウェブ アプリケーション）。

| 項目                         | ローカル                                          | 本番                                                 |
| ---------------------------- | ------------------------------------------------- | ---------------------------------------------------- |
| 承認済みの JavaScript 生成元 | `http://localhost:8787`                           | `https://<本番のドメイン>`                           |
| 承認済みのリダイレクト URI   | `http://localhost:8787/api/oauth/google/callback` | `https://<本番のドメイン>/api/oauth/google/callback` |

- スコープは `openid email profile` を要求している。追加の API の有効化は不要
- OAuth 同意画面が「テスト」の間は、テストユーザーに追加したアカウントしかログインできない

## 登録（メールアドレスの確認）

最初に受け取るのはメールアドレスだけ。名前とパスワードは、そのアドレスに届いたリンクを開いた人が決める。

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant A as API
  participant R as Resend（ローカルは resend-local）
  B->>A: POST /api/email-verifications { email }
  A-->>B: 202（登録済みかどうかに関係なく同じ）
  A->>R: リンク付きのメール（応答を返したあとで送る）
  R-->>B: メールのリンク（/signup。トークン付き）
  B->>A: POST /api/users { token, name, password }
  A-->>B: 201 + アクセストークンとリフレッシュトークンの Cookie
```

- **先にパスワードを受け取らない理由**: 登録時にパスワードも受け取ると、他人のメールアドレスで先に登録してパスワードを仕込める。本人があとでリンクを開くと、攻撃者の知っているパスワードのアカウントができてしまう。リンクを開いた人だけがパスワードを決められるようにして、これを防いでいる
- **登録の有無を漏らさない**: `POST /api/email-verifications` は、何も調べる前に 202 を返す（調べてメールを送るのは応答のあと。`waitUntil`）。応答の内容と時間は、登録済みでも未登録でも変わらない。登録済みのアドレスには、リンクの代わりに「すでに登録されています」というお知らせだけを送る
- **トークン**: 256bit の乱数。DB（`user_tmp`）に入れるのは SHA-256 のハッシュだけなので、DB を読めても他人の登録を完了できない。リンクは 24 時間有効
- **リンクは 1 回だけ**: 登録が済むと、そのアドレスの `user_tmp` の行をすべて消す（送り直したリンクも使えなくなる）。期限切れ・使用済み・不正なトークンは 401、リンクを開く前にそのアドレスが別の方法（GitHub / Google）で登録されていたら 409

## パスワードの再設定

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant A as API
  participant R as Resend（ローカルは resend-local）
  B->>A: POST /api/password-resets { email }
  A-->>B: 202（登録済みかどうかに関係なく同じ）
  A->>R: リンク付きのメール（パスワードを持つユーザーにだけ）
  R-->>B: メールのリンク（/reset-password。トークン付き）
  B->>A: PUT /api/password { token, password }
  A-->>B: 204 + ログインの Cookie を消す
  A->>R: 「パスワードが変更されました」のお知らせ
```

- **メールを送る相手**: パスワードを持つ、退会していないユーザーだけ。未登録のアドレスや、GitHub / Google だけで登録したユーザーには何も送らない。応答はどの場合も同じ 202
- **トークン**: 登録と同じく 256bit の乱数で、DB（`user_password_reset`）にはハッシュだけを入れる。リンクは 30 分有効で、1 回しか使えない（`DELETE … RETURNING` で取り出すので、同時に 2 回使われても通るのは 1 回）
- **変更したとき**: パスワードのハッシュを入れ替え、そのユーザーの全ログイン（リフレッシュトークンの系列）と、残っている再設定リンクを消す。再設定したブラウザもログイン状態にはしない（新しいパスワードでログインし直す）。発行済みのアクセストークンは、期限（最長 5 分）まで通る
- **2 段階認証は解除しない**: メールを読めるだけでは 2 段階目を越えられない
- **お知らせ**: 変更後に本人へメールを送る。身に覚えがなければ気付ける。送信に失敗しても変更は取り消さない（警告ログを出す）

## 2 段階認証

任意で有効にできる。方式は TOTP（[RFC 6238](https://datatracker.ietf.org/doc/html/rfc6238)。Google Authenticator や 1Password などの認証アプリが 30 秒ごとに出す 6 桁のコード）。パスワードでも GitHub / Google でも、有効なユーザーのログインには 2 段階目が要る。

### 有効にする

```mermaid
sequenceDiagram
  participant B as ブラウザ（ログイン中）
  participant A as API
  participant P as 認証アプリ
  B->>A: POST /api/me/totp
  A-->>B: 201 { secret, uri }（未確認の秘密を 10 分だけ保存）
  B->>B: uri を QR コードにして表示（uqr）
  P->>B: QR コードを読み取る（または secret を手で入力）
  B->>A: PUT /api/me/totp { code }（アプリに出た 6 桁）
  A-->>B: 200 { recoveryCodes }（ここで有効になる）
```

- **ライブラリ**: コードの生成と検証は [`otpauth`](https://www.npmjs.com/package/otpauth)、QR コードは [`uqr`](https://www.npmjs.com/package/uqr)。QR コードは `otpauth://totp/…` の URI をブラウザの中で SVG にしている（秘密を外部の QR コード生成サービスに送らない）
- **確認してから有効にする**: 秘密を発行しただけでは有効にならない。アプリに出たコードを 1 回通して、読み取れたことを確かめてから有効にする（読み取りに失敗したままログインできなくなるのを防ぐ）
- **秘密は暗号化して保存する**: TOTP の秘密は検証のたびに元の値が要るので、パスワードのようにハッシュにはできない。`TOTP_ENCRYPTION_KEY` で暗号化（JWE。AES-256-GCM）してから D1 に入れる。暗号文にはユーザー ID を結び付けてあり、別のユーザーの行に付け替えた暗号文は受け付けない
- **リカバリーコード**: 有効にしたときに 10 個を 1 回だけ表示する（80bit の乱数。`XXXX-XXXX-XXXX-XXXX`）。DB には SHA-256 のハッシュだけを入れ、使ったものは消す。認証アプリを使えないときに、コードの代わりに 1 個で 1 回ログインできる
- **無効にする**: `DELETE /api/me/totp` に、認証アプリのコードかリカバリーコードを `Second-Factor-Code` ヘッダーで付ける。ログイン中の Cookie だけでは無効にできない

### ログイン

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant A as API
  B->>A: POST /api/session { email, password }（または GitHub / Google のコールバック）
  A-->>B: 202 { secondFactor: "totp" } + __Host-second_factor_token（10 分）
  B->>A: POST /api/session/second-factor { code }
  alt コードが正しい
    A-->>B: 201 + アクセストークンとリフレッシュトークンの Cookie
  else コードが違う
    A-->>B: 401（Cookie は残る。入力し直せる）
  else 15 分以内に 5 回違った
    A-->>B: 429 + Retry-After
  end
```

- **1 段階目ではログインさせない**: パスワード（または GitHub / Google）が通っても、渡すのは「2 段階目を待っている」ことを示すトークンだけ。アクセストークンとリフレッシュトークンは 2 段階目のあとに発行する。GitHub / Google のコールバックは `/` ではなく `/second-factor` へ戻す
- **2 段階目のトークン**: 署名した JWT（`typ: 2fa+jwt`）を `HttpOnly` Cookie で渡す。有効期限は 10 分で、サーバーには保存しない。`typ` と `aud` が違うので、アクセストークンやリフレッシュトークンとしては通らない
- **コードは 1 回だけ**: 受け付けたコードの時間ステップを `user_totp_use` に記録し、それ以前のステップのコードを通さない。同じコードが同時に 2 回届いても、一意制約で 1 回しか通らない。時計のずれは前後 1 ステップ（30 秒）まで許す
- **総当たり対策**: 6 桁は 100 万通りしかないので、間違いを数える。15 分以内に 5 回間違えると、正しいコードも含めて 429 で止める（`Retry-After` に残り秒数）。数えるのはコードを確かめる前で、数える処理と上限の確認を 1 つの SQL 文（`INSERT … SELECT … WHERE 件数 < 5`）で行う。確かめたあとに数えると、同時に届いた大量のリクエストがどれも「まだ 0 回」と読んでしまい、上限を超えて試せる。正しいコードが通ると、数え直しになる
- **ロックの副作用**: パスワードを知っている攻撃者は、間違ったコードを送り続けて本人の 2 段階目を止め続けられる（ログインはできない）。IP アドレスごとの制限は入れていない
- **すでにログイン中の端末**: 有効にしても、ほかの端末のログインは切らない。次のログインから 2 段階目が要る

## トークンの扱い

トークンは `HttpOnly` Cookie で、ブラウザが自分で送る。画面は「トークンを保存する・付ける・更新する」のどれもしない。ログイン中かどうかは `GET /api/me` の応答で決まる。

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant M as auth ミドルウェア
  participant H as handler
  B->>M: GET /api/me（Cookie はブラウザが付ける）
  alt アクセストークンが有効
    M->>H: userId
    H-->>B: 200
  else 無い・期限切れ
    M->>M: リフレッシュトークンを検証して取り替える
    M->>H: userId
    H-->>B: 200 + 新しい Cookie 2 つ
  else リフレッシュトークンも通らない
    M-->>B: 401 + Cookie を消す
  end
```

| 項目       | アクセストークン                                                                 | リフレッシュトークン                                                                            | 2 段階目のトークン                                        |
| ---------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 形式       | JWT（EdDSA / Ed25519 で署名。ヘッダーは `alg`・`typ: at+jwt`・`kid`）            | 同じ鍵で署名した JWT（`typ: rt+jwt`）                                                           | 同じ鍵で署名した JWT（`typ: 2fa+jwt`）                    |
| 中身       | `iss`・`aud`・`sub`（ユーザー ID）・`iat`・`exp`。個人情報は入れない             | `iss`・`aud`（別の値）・`sub`・`sid`（ログインの ID）・`jti`（トークンの ID）・`iat`・`exp`     | `iss`・`aud`（別の値）・`sub`・`iat`・`exp`               |
| 有効期限   | 5 分                                                                             | 使わないまま 7 日。更新を続けてもログインから 30 日                                             | 10 分                                                     |
| 受け渡し   | `__Host-access_token` Cookie                                                     | `__Host-refresh_token` Cookie                                                                   | `__Host-second_factor_token` Cookie                       |
| Cookie     | `HttpOnly`・`Secure`・`SameSite=Strict`・`Path=/`（JavaScript からは読めない）   | 同じ                                                                                            | 同じ                                                      |
| サーバー側 | 保存しない。公開鍵で署名を確かめ、`alg`・`typ`・`iss`・`aud`・期限を検証する     | 署名とクレームを検証したうえで、D1 の行（`sid`・`jti`）と突き合わせる。トークン自体は保存しない | 保存しない。試せる回数は、ユーザーごとの間違いの数で限る  |
| 取り消し   | できない（だから短命にしている）。退会だけは、ユーザーを引き直すのでその場で効く | ログアウトで、そのログインの系列を消す                                                          | できない（10 分で切れる。ログインが済むと Cookie を消す） |

- **既定で保護する**: `/api` 以下は、ミドルウェアの公開リストに無い操作すべてにログインを求める。リストに載せるのは `main.tsp` で `@useAuth(NoAuth)` にした操作だけ。操作を足しても、リストに足すまでは保護されたままになる
- **更新はサーバーがする**: アクセストークンが無い・切れているときは、ミドルウェアがリフレッシュトークンから作り直し、そのリクエストをそのまま続ける。更新用の API は無い
- **トークンの種類を取り違えない**: 3 種類とも同じ鍵で署名するので、`typ`（`at+jwt`・`rt+jwt`・`2fa+jwt`）と `aud` を種類ごとに別の値にして、検証でも自分の `typ` と `aud` を指定する。リフレッシュトークンや 2 段階目のトークンをアクセストークンの Cookie に入れても通らない（逆も同じ）
- **ローテーション**: リフレッシュトークンは 1 回しか使えない。使うたびに新しいものに取り替える。1 つのログイン（系列）が D1 に持つのは、今のトークンと 1 つ前のトークンの 2 行だけ
- **同時に来たリクエスト**: 複数のタブや並行したリクエストは、同じリフレッシュトークンを同時に送る。取り替えは一意制約で 1 回だけ起き、取り替えから 30 秒以内に同じトークンが来たら、取り替え先と同じトークンを返す（再利用とはみなさない）
- **再利用の検知**: 取り替えから 30 秒を過ぎたトークン、または 2 回以上前のトークンが来たら、コピーされたとみなす。そのログイン（系列）を消して警告ログを出す。本人と攻撃者を見分けられないので、両方をログアウトさせる
- **CSRF**: Cookie は `SameSite=Strict` なので、他サイトから始まったリクエストには付かない。加えて `hono/csrf` が、変更リクエスト（GET / HEAD / OPTIONS 以外）のうちフォームで送れる形のもの（`Content-Type` が無いか、フォーム系・`text/plain`）に、同一 origin を示す `Sec-Fetch-Site` か `Origin` を求める。JSON のリクエストは、他サイトからは CORS のプリフライトで止まる（API は CORS を許可していない）
- **パスワード**: bcrypt（コスト 10）。72 バイトを超えるパスワードは受け付けない。ログインは、メールアドレスが未登録でも 1 回ハッシュを計算し、応答の内容と時間から登録の有無が分からないようにしている
- **退会**: ログイン情報・メールアドレス・全ログインの系列・2 段階認証の設定・再設定リンクを消し、`user_leave` に行を足す。発行済みのアクセストークンも、`user_active` を引いているのでその場で使えなくなる
- **入力の上限**: 文字列の入力にはすべて上限がある（メールアドレス 254 文字、トークンと認可コード 2048 文字、メールのリンクのトークン 64 文字、`state` と PKCE の verifier 128 文字）。超えたものは 422 で、handler に届かない

### DPoP を使っていない理由

[DPoP](https://zenn.dev/indigo_san/articles/dpop-instead-of-bearer) は、トークンをクライアントの鍵に結び付けて、盗まれたトークンだけでは使えないようにする仕組み。リクエストごとの署名は鍵を持つクライアントにしか作れないので、画面側に鍵の管理と署名の処理が要る。

上の記事は、BFF のようにアクセストークンをサーバー側だけで管理する構成なら、DPoP を入れる利点は小さくなるとしている。この実装はそれに近い形で、トークンを `HttpOnly` Cookie に入れ、発行・検証・更新をすべてサーバーが行う。画面の JavaScript はトークンに触れないので、XSS があっても読み出せない。画面からトークンの処理をなくすことを優先して、DPoP は外した。

BFF と違い、トークンそのものはブラウザの Cookie に入っている。端末やブラウザから Cookie ごと抜かれた場合は、DPoP と違ってそのまま使われる。アクセストークンを 5 分にし、リフレッシュトークンをローテーションして再利用を検知することで、使える時間を限っている。

### GitHub / Google ログイン

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant A as API
  participant P as GitHub / Google
  B->>A: GET /api/oauth/github（ただのリンク）
  A-->>B: 302 + Cookie（state / PKCE の verifier）
  B->>P: 認可画面（state, code_challenge）
  P-->>B: 302 /api/oauth/github/callback?code&state
  B->>A: GET callback（Cookie 付き）
  A->>P: code + code_verifier をアクセストークンに交換し、プロフィールを読む
  A-->>B: 302 / + アクセストークンとリフレッシュトークンの Cookie
  B->>A: GET /api/me
  A-->>B: 200（ログイン中のユーザー）
```

2 段階認証が有効なユーザーは、コールバックが `/` ではなく `/second-factor` へ戻し、2 段階目のトークンの Cookie だけを渡す（「[2 段階認証](#2-段階認証)」を参照）。

- **トークンを URL に載せない**: コールバックは Cookie を付けて `/` へ戻すだけ。失敗したときは `/?error=oauth` へ戻す
- **state**: 256bit の乱数を `__Host-oauth_state` Cookie（`HttpOnly`・`Secure`・`SameSite=Lax`・10 分）に入れ、コールバックで照合する
- **PKCE**: GitHub / Google の両方で S256 を使う。verifier は `__Host-oauth_verifier` Cookie に入れ、トークン交換で送る。state と verifier は、成功しても失敗してもコールバックで消す
- **プロバイダーのトークン**: 本人確認のために 1 回使って捨てる。DB にも Cookie にも残さない。DB に残るのはプロバイダーのユーザー ID（`githubId` / `googleSub`）だけ
- **アカウントの紐付け**: メールアドレスが同じでも自動では紐付けない。別の方法で登録済みのメールアドレスなら `/?error=oauth` になる。確認済みのメールアドレスが無いアカウントもログインできない
- **メールアドレスは確認済みのものだけ**: パスワードでの登録はメールのリンクを通し、GitHub / Google からは確認済みのアドレスだけを受け取る。他人のメールアドレスで先に登録して、本人の登録を妨げることはできない

## JWT のベストプラクティスとの対応

JWT の署名と検証は [jose](https://github.com/panva/jose) で行う。トークンの種類ごとに `typ` を決められること、必須のクレームを指定できること、失敗の種類（期限切れかどうか）が型で分かること、同じライブラリで暗号化（JWE）もできることから、`hono/jwt` ではなくこちらを選んだ。

| 実践                                 | この実装                                                                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| アルゴリズムを検証側で固定する       | `jwtVerify` に `algorithms: ['EdDSA']` を渡す。ヘッダーの `alg` を信用しない                                                             |
| 非対称鍵で署名する                   | Ed25519。署名できるのは秘密鍵を持つこの Worker だけで、検証は公開鍵（JWKS）でできる。`kid` で鍵を選ぶので、止めずに入れ替えられる        |
| クレームを検証する                   | `iss`・`aud`・`exp` を検証し、必須のクレーム（`sub`・`iat`・`exp` など）が欠けたトークンを通さない。ペイロードの形はスキーマでも確かめる |
| トークンの種類を取り違えない         | 3 種類のトークンで `typ`（`at+jwt`・`rt+jwt`・`2fa+jwt`）と `aud` を分け、検証でも両方を指定する（RFC 8725 3.11・3.12）                  |
| 短命にする                           | アクセストークンは 5 分。発行後に取り消せないので、ログアウト後も最長 5 分は通る                                                         |
| ペイロードに秘密や個人情報を入れない | JWT は署名されているだけで、中身は誰でも読める。入れるのは ID（`sub`・`sid`・`jti`）だけ                                                 |
| JavaScript から読める場所に置かない  | 3 種類とも `HttpOnly` Cookie。localStorage・メモリ・IndexedDB のどこにも置かない                                                         |
| URL に載せない                       | Cookie でだけ送る。OAuth のコールバックでも URL にトークンを載せない                                                                     |
| キャッシュさせない                   | ログインが要る操作の応答と、Cookie を設定する応答（登録・ログイン・OAuth の開始とコールバック）は `Cache-Control: no-store`              |
| リフレッシュトークンを守る           | `__Host-` Cookie・ローテーション・再利用の検知・7 日 / 30 日の期限                                                                       |
| 鍵を守る                             | シークレットとして渡し、起動時に検証する。壊れた値でも鍵の断片をエラーに出さない。JWKS で配るのは公開鍵の項目だけ（`d` は配らない）      |

メールのリンクのトークン（登録・パスワードの再設定）は JWT ではなく、ただの乱数にしている。1 回で使い切るもので、どのみち DB の行と突き合わせるので、署名で自己完結させる利点が無い。乱数なら DB にハッシュだけを置けて、使ったら行を消すだけで取り消せる。

## API

`/api` 以下。全操作の入出力は `api.md`（`pnpm takibi` が生成）にある。

| メソッド | パス                                  | ログイン | 内容                                                                   |
| -------- | ------------------------------------- | -------- | ---------------------------------------------------------------------- |
| POST     | `/api/email-verifications`            | 不要     | 登録のリンクをメールで送る（常に 202）                                 |
| POST     | `/api/users`                          | 不要     | リンクのトークン・名前・パスワードで登録する（201 + Cookie）           |
| POST     | `/api/password-resets`                | 不要     | パスワード再設定のリンクをメールで送る（常に 202）                     |
| PUT      | `/api/password`                       | 不要     | リンクのトークンで新しいパスワードにする（204）                        |
| POST     | `/api/session`                        | 不要     | ログイン（201 + Cookie。2 段階認証が有効なら 202 + 2 段階目の Cookie） |
| POST     | `/api/session/second-factor`          | 不要     | 2 段階目の Cookie とコードでログインを完了する（201 + Cookie）         |
| DELETE   | `/api/session`                        | 不要     | ログアウト（204）                                                      |
| GET      | `/api/me`                             | 要       | ログイン中のユーザー                                                   |
| DELETE   | `/api/me`                             | 要       | 退会（204）                                                            |
| POST     | `/api/me/totp`                        | 要       | 2 段階認証の設定を始める（201。秘密と QR コード用の URI）              |
| PUT      | `/api/me/totp`                        | 要       | コードで確認して有効にする（200。リカバリーコード）                    |
| DELETE   | `/api/me/totp`                        | 要       | `Second-Factor-Code` ヘッダーのコードを確かめて無効にする（204）       |
| GET      | `/api/oauth/{github,google}`          | 不要     | GitHub / Google の認可画面へリダイレクトする                           |
| GET      | `/api/oauth/{github,google}/callback` | 不要     | ログインして `/` へ戻す（2 段階認証が有効なら `/second-factor` へ）    |
| GET      | `/api/.well-known/jwks.json`          | 不要     | トークンを検証する公開鍵（JWKS）                                       |

## 構成

```
main.tsp                 API の定義（TypeSpec）
typespeclint.config.ts   main.tsp の lint の設定（tspconfig.yaml から読まれる）
schema.prisma            DB の定義
vite.config.ts           Vite+ の設定はこの 1 つ（dev / build・lint / format・単体テスト）
lint/                    lint の設定（preset.ts）と、この repo 用のルール（custom.js）
src/
  api/
    routes/              main.tsp から生成（hono-takibi。編集しない）
    handlers/            HTTP ⇄ ユースケース。入力は c.req.valid()、応答は生成スキーマで parse する
    middleware/          認証（アクセストークンの検証と、リフレッシュ）
    usecases/            1 エンドポイント = 1 ユースケース。手順と分岐を書く
    services/            D1・外部 API（GitHub / Google / Resend）・JWT・TOTP・bcrypt。1 関数 = 1 つの仕事
    domain/              純粋関数（リフレッシュトークンの判定、OAuth の照合とプロフィール、メールの文面、2 段階目の判定）と、そのテスト
    errors/              失敗の型（Schema.TaggedError）
    constants/           決まった値（有効期限・Cookie の名前・iss / aud / typ）
    lib/                 Hono の Env 型
    infra/               Drizzle（D1）
  data/env.ts            環境変数の検証
  db/schema.ts           schema.prisma から生成（hekireki。編集しない）
  features/auth/         画面の部品（ログイン・登録・パスワードの再設定・2 段階認証・アカウント）
  routes/                画面のルート（TanStack Router。/・/signup・/forgot-password・/reset-password・/second-factor）
  hooks/・lib/           main.tsp から生成（TanStack Query・Hono Client）
e2e/                     以前の設計のテスト（今は通らない）と、Worker の起動・偽の GitHub / Google
scripts/                 鍵を作る（pnpm keygen）
```

依存の向きは `handlers → usecases → services → infra`。`domain` は usecase からだけ呼び、zod 以外に依存しない。`middleware` は service（トークンの検証）と usecase（リフレッシュ）を呼ぶ。`constants`・`errors`・`lib` はどの層にも依存しない。

### 書き方の約束

どれも lint（`pnpm check`）で確かめている。ルールの一覧と理由は `lint/custom.js` の先頭と `lint/preset.ts` にある。

- **生成したスキーマは handler だけ**: `@/api/routes` の `*Schema` を import できるのは handler だけ。usecase / service / domain は、必要な形を自分の `XxxInput` に書く
- **関数の引数は 1 つ**: usecase / service / domain の関数は、export しない補助関数も含めて `input: z.infer<typeof <関数名>Input>` だけを受け取る。`XxxInput` は同じファイルに置く、型のためのスキーマ（検証は handler の `c.req.valid()` で済んでいる）
- **handler の入力は 1 つの `data`**: `const data = c.req.valid('json')`。複数あるときは `const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }` と 1 つにまとめる
- **Effect は上から読める形で**: Effect を返す関数は `Effect.fn('<関数名>')(function* (input) { … })`。失敗は `return yield* new XxxError(…)` で上げ、失敗からの立て直しは `const r = yield* Effect.result(…)` と `if (Result.isFailure(r))` で書く。usecase / service / middleware では `.pipe`・`Effect.catchTag`・`Effect.flatMap` などのつなぐ書き方を使わない
- **domain は式で書いた純粋関数**: `export const f = (input) => …`（`function` 宣言は使わない）。今の時刻や乱数は引数で受け取り、同名の `.test.ts` を必ず置く
- **domain は Input と関数の組だけ**: domain のファイルに置くスキーマは、どれか 1 つの関数の `<関数名>Input` だけ（Input 1 つに関数 1 つ）。domain の中では `.parse()` しない。値の検証と正規化は、値が入ってくる境界（リクエストは生成したスキーマ、GitHub / Google の応答は service のスキーマ）で済ませ、domain は検証済みの値を受け取って判断だけをする
- **決まった値は parse しない**: 有効期限などは `src/api/constants` にそのまま書いて import する。1 か所でしか使わない値やスキーマは、その場に書く
- **署名・暗号化・ハッシュを手書きしない**: JWT と JWE は jose（`SignJWT` / `jwtVerify`・`EncryptJWT` / `jwtDecrypt`）、SHA-256 は `hono/utils/crypto`（`sha256`）、Cookie は `hono/cookie`、TOTP は otpauth。`src/api` では `crypto.subtle` と `TextEncoder` を使わない。乱数（`state`・PKCE の verifier・メールのリンクのトークン）だけは用意が無いので `crypto.getRandomValues` を使う

### ブランド（`x-brand`）を付ける場所

値の取り違え（メールアドレスとパスワード、ユーザー ID とトークンの ID など）を型エラーにするために、zod のブランドを使う。付けるのは「検証して値が生まれる境界」のスキーマだけにする。

| 境界                                                     | ブランド                                                                                                                                                                                                                  | 防ぐこと                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| リクエスト（`main.tsp` の `x-brand` → 生成したスキーマ） | `Email`・`NewUserName`・`NewPassword`・`Password`・`RefreshToken`・`SecondFactorToken`・`EmailVerificationToken`・`PasswordResetToken`・`SecondFactorCode`・`TotpCode`・`AuthorizationCode`・`OauthState`・`PkceVerifier` | 検証していない値や、別の項目の値を usecase に渡すこと（登録のトークンをパスワード再設定に使う、など） |
| 検証済みの JWT のクレーム（`services/jwt.ts`）           | `UserId`・`RefreshTokenFamilyId`・`RefreshTokenId`                                                                                                                                                                        | 署名を確かめていない ID や、種類の違う ID で DB を引くこと                                            |
| プロバイダーの応答（`services/github.ts`・`google.ts`）  | `GithubId`・`GoogleSub`・`Email`                                                                                                                                                                                          | GitHub の ID と Google の `sub` を取り違えること。正規化していないメールアドレスでユーザーを探すこと  |
| パスワードのハッシュ化（`services/passwords.ts`）        | `HashedPassword`                                                                                                                                                                                                          | ハッシュする前のパスワードを DB に保存すること                                                        |

付けないもの: DB から読んだ値、サーバーが作った ID、日時・秒数・定数、redirect_uri。これらは検証する境界を通らないので、ブランドを付けるには「ラベルを貼るためだけの `.parse()`」が要る。それは書かない（`HashedPassword` だけは例外で、ハッシュした結果を 1 回 parse している。平文を保存する間違いを型で止める価値が大きいため）。

### Effect でのエラー処理

失敗は例外ではなく、型に現れる値（`Schema.TaggedError`）で返す。handler は `Match.exhaustive` で全種類を HTTP の応答に対応させるので、ユースケースが返すエラーを増やすと、対応を書くまで型エラーになる。

| エラー                      | 出どころ                                        | 応答                                                                                                                                   |
| --------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `UnauthorizedError`         | usecase                                         | 401                                                                                                                                    |
| `ForbiddenError`            | usecase（2 段階認証の確認・解除でコードが違う） | 403                                                                                                                                    |
| `ConflictError`             | usecase                                         | 409                                                                                                                                    |
| `TooManyRequestsError`      | usecase（2 段階目のロック）                     | 429 と `Retry-After`                                                                                                                   |
| `InvalidTokenError`         | service（JWT の検証）・usecase                  | ミドルウェアが 401 にして Cookie を消す。ログアウトでは無視して 204 を返す                                                             |
| `UniqueConstraintError`     | service（D1 の一意制約）                        | usecase が `ConflictError` か読み直しに変える。handler には届かない                                                                    |
| `ForeignKeyConstraintError` | service（D1 の外部キー制約）                    | usecase が `InvalidTokenError` に変える（更新と同時にログアウトされたとき）                                                            |
| `OauthProviderError`        | service（GitHub / Google の応答）               | `/?error=oauth` へリダイレクトし、状態コードと本文をログに出す                                                                         |
| `MailError`                 | service（Resend）                               | 応答は変えない。メールを送る操作はすでに 202 を返しているので、ログに出すだけ。パスワード変更のお知らせは、警告ログを出して 204 のまま |
| `DatabaseError`             | service                                         | 500（原因をログに出す）                                                                                                                |
| 入力の検証の失敗            | `defaultHook`（生成したスキーマ）               | 422                                                                                                                                    |
| 想定外の例外                | —                                               | `app.onError` が 500 にする                                                                                                            |

API が返すエラーの応答は RFC 9457 の problem details（`application/problem+json`）。`hono/csrf` が止めたリクエストだけは、本文が `Forbidden` の 403 になる。OAuth のコールバックは画面遷移なので、`UnauthorizedError` と `ConflictError` も `/?error=oauth` へのリダイレクトにしている。

## DB

![ER](./ER.png)

そーだいさんの 2 つの記事（[参考](#参考)）に沿っている。ログイン方法はテーブルを足して増やし、状態はフラグではなく状態ごとのテーブルで表す。メールの確認・パスワードの再設定・2 段階認証も同じ考え方で、列の追加や UPDATE ではなく、事実ごとのテーブルの行で表している。

| テーブル                                                                 | 役割                                                                                                         |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `users`                                                                  | 全ユーザーの親。INSERT だけを行い、UPDATE しない                                                             |
| `user_tmp`                                                               | 仮登録。確認待ちのメールアドレスと、リンクのトークンのハッシュ・期限。登録が済むと、そのアドレスの行を消す   |
| `user_email`                                                             | メールアドレス。ログイン方法とは独立に持つ                                                                   |
| `user_login_hashed_password` / `user_login_github` / `user_login_google` | ログイン方法ごとに 1 テーブル。NULL になる列を作らず、方法の追加はテーブルの追加で済む                       |
| `user_active` / `user_leave`                                             | 有効・退会を、状態ごとのテーブルの行で表す（`delete_flag` のような列を持たない）                             |
| `user_refresh_token_family`                                              | 1 回のログイン = 1 行（系列）。リフレッシュトークンの `sid`。ログアウトと再利用の検知で消す                  |
| `user_refresh_token`                                                     | リフレッシュトークンの `jti`。取り替えは UPDATE ではなく次の行の INSERT で表し、一意制約で 1 回に限る        |
| `user_password_reset`                                                    | パスワード再設定のリンク。トークンのハッシュと期限。使うと消す                                               |
| `user_totp_tmp`                                                          | 確認待ちの 2 段階認証の秘密（暗号化済み）。10 分で期限切れ                                                   |
| `user_totp`                                                              | 確認済みの秘密（暗号化済み）。この行があることが「2 段階認証が有効」を表す（`users` にフラグの列を持たない） |
| `user_totp_use`                                                          | 受け付けたコードの時間ステップ。`(userId, counter)` の一意制約で、同じコードを 2 回通さない                  |
| `user_totp_failure`                                                      | 2 段階目の間違い。コードを確かめる前に 1 行足し、正しければ消す。15 分以内の行が 5 つあればロックする        |
| `user_totp_recovery_code`                                                | 未使用のリカバリーコードのハッシュ。使うと消す                                                               |

パスワードの変更だけは「行の入れ替え」で表している（`user_login_hashed_password` の行を消して入れ直す。UPDATE はしない）。

退会すると、ログイン情報・メールアドレス・系列・2 段階認証の行・再設定リンクと `user_active` の行を消し、`user_leave` に行を足す。`users` の行は残る。期限切れの行は、同じユーザー（仮登録は同じメールアドレス）が次に同じ操作をしたときに消す。

## テスト

| 種類 | コマンド    | 確かめること                                                                                                                                                                                                         |
| ---- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 単体 | `pnpm test` | `src/api/domain` の純粋関数（リフレッシュトークンの判定 = 取り替え・猶予・再利用・期限、OAuth の照合とプロフィールの組み立て、メールの文面 = リンク・期限・HTML のエスケープ、2 段階目のコードの種類とロックの判定） |

- 単体テストは domain だけに置く。分岐は domain の純粋関数に寄せ、usecase には手順だけを書く
- API を通すテスト（Cookie・ローテーション・CSRF・OAuth・メール・2 段階認証）は、今はリポジトリに無い。`e2e/` に残っているのは以前の設計（DPoP）向けのテストで、今の API では通らない。書き直すまで `pnpm e2e` は失敗する
- `e2e/worker.ts`（ビルドした Worker を Miniflare で起動する）と `e2e/fake-providers.ts`（偽の GitHub / Google）は今の API でも使える。Worker から外へ出るリクエストを受け取れるので、Resend 宛てのリクエストも同じ場所で受けてメールを読める。書き直すときの土台になる

## 含めていないもの

- IP アドレスごとの回数制限（ログイン・メールの送信）。Cloudflare の Rate Limiting などで別に行う。今のままだと、登録とパスワード再設定のメールは同じアドレスに何通でも送れる
- 2 段階認証まわり: リカバリーコードの再発行、TOTP 以外の方法（メールのコード・パスキー）、必須にする設定、有効・無効にしたときのお知らせメール、有効にするときの再認証（パスワードの再入力）、`TOTP_ENCRYPTION_KEY` の入れ替え、認証アプリもリカバリーコードも失くしたときの復旧
- ログイン中のパスワード変更、メールアドレスの変更
- ログイン方法の追加・紐付けの画面、ログインの履歴（`user_auth_log`）
- CSP などのセキュリティヘッダー
- 期限切れの行と、退会済みユーザー（`user_leave` に入った `users`）を消す定期処理（Cron Triggers など）
- API を通す自動テスト（上の「テスト」を参照）

## 参考

- [データベース設計の基本とアジャイル開発 - そーだいが解説する変化に対応する実装（Agile Journey）](https://agilejourney.uzabase.com/entry/2022/07/28/103000): `users` / `user_email` / `user_login_hashed_password` と、ログイン方法をテーブルの追加で増やす設計
- [ユーザ情報を保存する時のテーブル設計（そーだいなるらくがき帳）](https://soudai.hatenablog.com/entry/2018/05/01/204442): `users` は INSERT だけにし、状態ごとにテーブル（`user_active` / `user_leave`）を作る設計
- [JSON Web Tokens - jwt.io](https://www.jwt.io/ja): JWT のデバッガー。トークンを貼ると、ヘッダー（`alg` / `typ` / `kid`）とペイロードを確かめられる
- [Authorization: Bearer を書くのをやめて、DPoPを使おう（Zenn）](https://zenn.dev/indigo_san/articles/dpop-instead-of-bearer): DPoP の仕組みと、どの構成で効くか
- [Effect の LLMS.md](https://github.com/Effect-TS/effect-smol/blob/main/LLMS.md): `Effect.fn` で関数を書く方針
- [resend-local](https://github.com/y-hiraoka/resend-local): Resend の API をローカルで代わりに受けるサーバー。送ったメールをダッシュボードで読める
- [jose](https://github.com/panva/jose): JWT の署名・検証（JWS）と暗号化（JWE）
- [otpauth](https://github.com/hectorm/otpauth) / [uqr](https://github.com/unjs/uqr): TOTP のコードの生成・検証と、QR コードの生成
- [RFC 6238（TOTP）](https://datatracker.ietf.org/doc/html/rfc6238) / [RFC 8725（JWT のベストプラクティス）](https://datatracker.ietf.org/doc/html/rfc8725)
