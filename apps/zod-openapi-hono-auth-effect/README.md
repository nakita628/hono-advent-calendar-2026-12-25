# zod-openapi-hono-auth-effect

メールアドレスとパスワード / GitHub / Google でログインし、JWT のアクセストークンとリフレッシュトークンで認証する。登録とパスワードの再設定はメールのリンクを通し、ログインには 2 段階認証（認証アプリのコード）を足せる。エラー処理は [Effect](https://effect.website) で書いている。

どの方法でログインしても、発行するものは同じ（アクセストークンとリフレッシュトークン。どちらも `HttpOnly` Cookie）。トークンを扱うのはサーバーだけで、画面の JavaScript はトークンを持たない。

| できること         | 流れ                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| 登録               | メールアドレスを入力 → 届いたリンクを開いて、名前とパスワードを決める                  |
| ログイン           | パスワード / GitHub / Google。2 段階認証が有効なら、続けて認証アプリのコードを入力する |
| パスワードの再設定 | メールアドレスを入力 → 届いたリンクを開いて、新しいパスワードを決める                  |
| 2 段階認証         | QR コードを認証アプリで読み取って有効にする（TOTP）。リカバリーコードを 10 個発行する  |
| 端末の管理         | ログイン中の端末を一覧で見て、ほかの端末を 1 台ずつ、またはまとめてログアウトさせる    |
| 退会               | すべての端末でログインが終わる。残りのデータは、1 日 1 回の処理が消す                  |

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

- `http://localhost:8787` で開く。redirect_uri とメールのリンクはリクエストの origin から作り、Cookie は `Secure` なので、LAN の IP（`http://192.168.x.x:8787` など）ではログインできない
- 登録とパスワードの再設定はメールを通す。届いたメールは `http://localhost:8005/dashboard/emails` で読む（「[メール](#メール)」を参照）。`pnpm mail` を起動していないと、API は 202 を返すがメールは届かず、サーバーのログに `メールエラー` が出る
- ローカルの確認は Chrome 系で行っている。Safari は `http://localhost` で `Secure` な Cookie を保存しないバージョンがある（[WebKit Bug 232088](https://bugs.webkit.org/show_bug.cgi?id=232088)）
- GitHub / Google を試さない場合も、4 つの値は空にできない（起動時に検証している）。適当な文字列を入れれば、パスワードでのログインは動く

| コマンド              | 何をするか                                                                             |
| --------------------- | -------------------------------------------------------------------------------------- |
| `pnpm check`          | フォーマット + lint + 型チェック（Vite+。設定は `vite.config.ts` と `lint/`）          |
| `pnpm knip`           | 使っていないコードと依存を探す（[knip](https://knip.dev)。先に `pnpm build`）          |
| `pnpm lint:tsp`       | `main.tsp` の lint（[typespeclint](https://www.npmjs.com/package/typespeclint)）       |
| `pnpm format:tsp`     | `main.tsp` の整形                                                                      |
| `pnpm test`           | 単体テスト（Vitest。`src/api/domain` の純粋関数だけ）                                  |
| `pnpm takibi`         | `main.tsp` から `src/api/routes`・`src/lib/client.ts`・`src/hooks`・`api.md`           |
| `pnpm hekireki`       | `schema.prisma` から `src/db/schema.ts`（Drizzle）・`ER.png`・`docs/`（DB の説明）     |
| `pnpm keygen`         | 署名鍵と、2 段階認証の秘密を暗号化する鍵を作る（`.env` に足す 3 行を出力する）         |
| `pnpm mail`           | [resend-local](https://github.com/y-hiraoka/resend-local) を起動する（メールの受け皿） |
| `pnpm build`          | Worker と画面をビルドする                                                              |
| `pnpm remote:migrate` | 本番の D1 にマイグレーションを適用                                                     |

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

### デプロイするときに見直す値

`cloudflare.config.ts` には秘密ではない設定を書いている。デプロイする前に、次の 2 つを自分の環境に合わせる。

- **D1 の `id`**（`0000…`）: 仮の値。作成した D1 の ID に差し替える（`package.json` の `local:migrate` / `remote:migrate` も同じ ID を使っている）
- **回数制限の `namespace`**（このアプリは `1003`・`1004`）: Cloudflare のアカウントの中で、ほかと重ならない番号にする。同じ番号どうしは、別の Worker とも回数を共有する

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
- **同じ宛先へは 1 分に 5 通まで**: 登録とパスワードの再設定を合わせて、宛先ごとに数える。他人のアドレスを何度も入力して、メールを送りつけるのを防ぐ。超えた分は送らずに警告をログに出し、応答は 202 のまま変えない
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

## 登録とメールアドレスの確認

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
- **すでにログイン中の端末**: 有効にしても、ほかの端末のログインは切らない。次のログインから 2 段階目が要る。いまのログインも終わらせたいときは、アカウントの画面でほかの端末をまとめてログアウトさせる（「[ログイン中の端末](#ログイン中の端末)」を参照）

## トークンの扱い

トークンは `HttpOnly` Cookie で、ブラウザが自分で送る。画面は「トークンを保存する・付ける・更新する」のどれもしない。ログイン中かどうかは `GET /api/me` の応答で決まる。

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant M as auth ミドルウェア
  participant H as handler
  B->>M: GET /api/me（Cookie はブラウザが付ける）
  alt アクセストークンが有効
    M->>H: userId, deviceId
    H-->>B: 200
  else 無い・期限切れ
    M->>M: リフレッシュトークンを検証して取り替える
    M->>H: userId, deviceId
    H-->>B: 200 + 新しい Cookie 2 つ
  else リフレッシュトークンも通らない
    M-->>B: 401 + Cookie を消す
  end
```

| 項目       | アクセストークン                                                                             | リフレッシュトークン                                                                            | 2 段階目のトークン                                        |
| ---------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 形式       | JWT（EdDSA / Ed25519 で署名。ヘッダーは `alg`・`typ: at+jwt`・`kid`）                        | 同じ鍵で署名した JWT（`typ: rt+jwt`）                                                           | 同じ鍵で署名した JWT（`typ: 2fa+jwt`）                    |
| 中身       | `iss`・`aud`・`sub`（ユーザー ID）・`sid`（ログインの ID）・`iat`・`exp`。個人情報は入れない | `iss`・`aud`（別の値）・`sub`・`sid`（同じ）・`jti`（トークンの ID）・`iat`・`exp`              | `iss`・`aud`（別の値）・`sub`・`iat`・`exp`               |
| 有効期限   | 5 分                                                                                         | 使わないまま 7 日。更新を続けてもログインから 30 日                                             | 10 分                                                     |
| 受け渡し   | `__Host-access_token` Cookie                                                                 | `__Host-refresh_token` Cookie                                                                   | `__Host-second_factor_token` Cookie                       |
| Cookie     | `HttpOnly`・`Secure`・`SameSite=Strict`・`Path=/`（JavaScript からは読めない）               | 同じ                                                                                            | 同じ                                                      |
| サーバー側 | 保存しない。公開鍵で署名を確かめ、`alg`・`typ`・`iss`・`aud`・期限を検証する                 | 署名とクレームを検証したうえで、D1 の行（`sid`・`jti`）と突き合わせる。トークン自体は保存しない | 保存しない。試せる回数は、ユーザーごとの間違いの数で限る  |
| 取り消し   | できない（だから短命にしている）。退会だけは、ユーザーを引き直すのでその場で効く             | ログアウト（ほかの端末からさせるものも含む）で、そのログインの系列を消す                        | できない（10 分で切れる。ログインが済むと Cookie を消す） |

- **既定で保護する**: `/api` 以下は、ミドルウェアの公開リストに無い操作すべてにログインを求める。リストに載せるのは `main.tsp` で `@useAuth(NoAuth)` にした操作だけ。操作を足しても、リストに足すまでは保護されたままになる
- **更新はサーバーがする**: アクセストークンが無い・切れているときは、ミドルウェアがリフレッシュトークンから作り直し、そのリクエストをそのまま続ける。更新用の API は無い
- **トークンの種類を取り違えない**: 3 種類とも同じ鍵で署名するので、`typ`（`at+jwt`・`rt+jwt`・`2fa+jwt`）と `aud` を種類ごとに別の値にして、検証でも自分の `typ` と `aud` を指定する。リフレッシュトークンや 2 段階目のトークンをアクセストークンの Cookie に入れても通らない（逆も同じ）
- **ローテーション**: リフレッシュトークンは 1 回しか使えない。使うたびに新しいものに取り替える。1 つのログイン（系列）が D1 に持つのは、今のトークンと 1 つ前のトークンの 2 行だけ
- **同時に来たリクエスト**: 複数のタブや並行したリクエストは、同じリフレッシュトークンを同時に送る。取り替えは一意制約で 1 回だけ起き、取り替えから 30 秒以内に同じトークンが来たら、取り替え先と同じトークンを返す（再利用とはみなさない）
- **再利用の検知**: 取り替えから 30 秒を過ぎたトークン、または 2 回以上前のトークンが来たら、コピーされたとみなす。そのログイン（系列）を消して警告ログを出す。本人と攻撃者を見分けられないので、両方をログアウトさせる
- **CSRF**: Cookie は `SameSite=Strict` なので、他サイトから始まったリクエストには付かない。加えて `hono/csrf` が、変更リクエスト（GET / HEAD / OPTIONS 以外）のうちフォームで送れる形のもの（`Content-Type` が無いか、フォーム系・`text/plain`）に、同一 origin を示す `Sec-Fetch-Site` か `Origin` を求める。JSON のリクエストは、他サイトからは CORS のプリフライトで止まる（API は CORS を許可していない）
- **パスワード**: bcrypt（コスト 10）。72 バイトを超えるパスワードは受け付けない。ログインは、メールアドレスが未登録でも 1 回ハッシュを計算し、応答の内容と時間から登録の有無が分からないようにしている
- **ログインの試行は 1 分に 10 回まで**: メールアドレスごとに、パスワードを確かめる前に数える。超えると、正しいパスワードでも 429 を返す（`Retry-After` は 60 秒）。登録していないアドレスも同じように数えるので、登録の有無は分からない
- **退会**: `user_active` の行を `user_leave` に移し、全ログインの系列を消す（「[退会と日次の処理](#退会と日次の処理)」を参照）。発行済みのアクセストークンでも、ユーザーは `user_active` から引くので、その場で何も読めなくなる
- **入力の上限**: 文字列の入力にはすべて上限がある（メールアドレス 254 文字、トークンと認可コード 2048 文字、メールのリンクのトークン 64 文字、`state` と PKCE の verifier 128 文字）。超えたものは 422 で、handler に届かない

### ログイン中の端末

アカウントの画面に、ログイン中の端末を最後に使った順に並べる。失くした端末や身に覚えのない端末は、1 台ずつ、またはまとめてログアウトさせられる。

```mermaid
sequenceDiagram
  participant B as ブラウザ（この端末）
  participant A as API
  participant D as D1
  participant L as 失くした端末
  B->>A: GET /api/me/devices
  A->>D: 期限の切れていないログインを読む
  A-->>B: 200 [{ id, name, createdAt, lastUsedAt, current }]
  B->>A: DELETE /api/me/devices/{id}
  A->>D: そのログインの行を消す
  A-->>B: 204
  L->>A: 次にトークンを更新するとき（最長 5 分後）
  A-->>L: 401 + Cookie を消す
```

- **ログイン 1 回を 1 台と数える**: 一覧に出すのは、期限の切れていないログイン（リフレッシュトークンの系列）。端末の ID は、その系列の ID（`sid`）と同じ。アクセストークンにも同じ `sid` を入れてあるので、どれが「この端末」かが分かる。同じブラウザでも、Cookie を消してログインし直すと、別の 1 台になる。同時にログインできる台数に上限は無い
- **名前**: ログインしたときの `User-Agent` を系列の行に残し、一覧を返すときに [bowser](https://github.com/bowser-js/bowser) で読み取る（`Chrome（macOS）`）。`User-Agent` は端末が名乗るもので、偽れる。見分ける目安にだけ使い、認証の判断には使わない。送ってこなければ「不明な端末」になり、512 文字を超えた分は捨てる。どちらでもログインは断らない
- **最後に使った日時**: 今のリフレッシュトークンを発行した日時。トークンを更新するたびに進む。アクセストークンだけで済んだリクエストは数えないので、実際より最長 5 分ほど古い
- **使えなくなるのは最長 5 分後**: 発行済みのアクセストークンは取り消せないので、ログアウトさせた端末も、その期限までは使える（画面にもそう書いてある）。その場で全端末が使えなくなるのは、退会だけ
- **身に覚えのない端末があったら**: パスワードを知られているおそれがあり、ログアウトさせてもまた入られる。[パスワードの再設定](#パスワードの再設定)なら、パスワードを変えて全端末をログアウトさせるところまで、一度に済む
- **ほかの人の端末には触れない**: 読むときも消すときも、必ずユーザー ID で絞る。知らない ID でも、ほかの人の端末の ID でも、応答は同じ 204 で、何も起きない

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

## 認証のベストプラクティスとの対応

OWASP の [Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) / [Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) / [Multifactor Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) Cheat Sheet と、[NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) に照らした。採っていないものは「[含めていないもの](#含めていないもの)」にある。

| 実践                                                                                                                                                                                       | この実装                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 登録の有無を漏らさない                                                                                                                                                                     | 登録とパスワードの再設定は、何も調べる前に 202 を返す。ログインの失敗はどれも同じ 401 で、未登録のアドレスでもハッシュを 1 回計算して、応答の時間を揃える |
| メールアドレスの持ち主を確かめる                                                                                                                                                           | リンクを開いた人だけが、名前とパスワードを決められる。GitHub / Google からは、確認済みのアドレスだけを受け取る                                            |
| 総当たりを止める                                                                                                                                                                           | ログインはアドレスごとに 1 分 10 回まで。2 段階目は 15 分に 5 回までで、こちらは DB で厳密に数える                                                        |
| パスワードを元に戻せない形で保存する                                                                                                                                                       | bcrypt（コスト 10）。bcrypt が読まない 73 バイト目以降は、黙って切り捨てずに断る                                                                          |
| 文字種の決まりや、定期的な変更を求めない                                                                                                                                                   | 決まりは長さ（8〜72 文字）だけ                                                                                                                            |
| 再設定のリンクは、推測できず、短命で、1 回だけ                                                                                                                                             | 256bit の乱数で 30 分有効。1 回使うと消える。DB に入れるのはハッシュだけ                                                                                  |
| 再設定したら、ほかのログインを終わらせて知らせる                                                                                                                                           | 全ログインの系列を消し、本人にお知らせを送る。再設定したブラウザもログインさせない                                                                        |
| ログイン中の端末を見せて、終わらせられるようにする（[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#simultaneous-session-logons)） | アカウントの画面に一覧があり、ほかの端末を 1 台ずつ、またはまとめてログアウトさせられる                                                                   |
| 2 段階目を用意し、解除にも要求する                                                                                                                                                         | TOTP。コードは 1 回だけ使え、解除にも認証アプリのコードかリカバリーコードが要る                                                                           |
| ログインを JavaScript から読ませない                                                                                                                                                       | `__Host-` で始まる `HttpOnly`・`Secure`・`SameSite=Strict` の Cookie だけで持つ                                                                           |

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
| GET      | `/api/me/devices`                     | 要       | ログイン中の端末の一覧（最後に使った順）                               |
| DELETE   | `/api/me/devices`                     | 要       | この端末のほかを、すべてログアウトさせる（204）                        |
| DELETE   | `/api/me/devices/{id}`                | 要       | 端末を 1 台ログアウトさせる（204）                                     |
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
docs/                    schema.prisma から生成（hekireki。テーブルの説明・ER 図・クエリの例。編集しない）
vite.config.ts           Vite+ の設定はこの 1 つ（dev / build・lint / format・単体テスト）
lint/                    lint の設定（preset.ts）と、この repo 用のルール（custom.js）
src/
  index.ts               Worker の入口（HTTP のリクエストと、日次の処理）
  api/
    routes/              main.tsp から生成（hono-takibi。編集しない）
    handlers/            HTTP ⇄ ユースケース。入力は c.req.valid()、応答は生成スキーマで parse する。日次の処理の入口も置く
    middleware/          認証（アクセストークンの検証と、リフレッシュ）と、User-Agent の受け取り
    usecases/            1 エンドポイント（と日次の処理）= 1 ユースケース。手順と分岐を書く
    services/            D1・外部 API（GitHub / Google / Resend）・JWT・TOTP・bcrypt・User-Agent の読み取り。1 関数 = 1 つの仕事
    domain/              純粋関数（リフレッシュトークンの判定、OAuth の照合とプロフィール、メールの文面、2 段階目の判定、端末の名前）と、そのテスト
    errors/              失敗の型（Schema.TaggedError）
    constants/           決まった値（有効期限・Cookie の名前・iss / aud / typ）
    lib/                 Hono の Env 型
    infra/               Drizzle（D1）と、回数制限（Rate Limiting バインディング）
  data/env.ts            環境変数の検証
  db/schema.ts           schema.prisma から生成（hekireki。編集しない）
  style.css              Tailwind CSS の読み込みと、デザイントークン
  components/            画面の部品（Button・TextField・Alert・Card・Section・Toaster）。props を受け取って描くだけ
  features/auth/         画面（ログイン・登録・パスワードの再設定・2 段階認証・ログイン中の端末・アカウント）
  routes/                画面のルート（TanStack Router。/・/signup・/forgot-password・/reset-password・/second-factor）
  hooks/・lib/           main.tsp から生成（TanStack Query・Hono Client）
scripts/                 鍵を作る（pnpm keygen）
```

依存の向きは `handlers → usecases → services → infra`。`domain` は usecase からだけ呼び、zod 以外に依存しない。`middleware` は service（トークンの検証）と usecase（リフレッシュ）を呼ぶ。`constants`・`errors`・`lib` はどの層にも依存しない。

### 書き方の約束

「ヘルパー関数は作らない」のほかは、lint（`pnpm check`）で確かめている。ルールの一覧と理由は `lint/custom.js` の先頭と `lint/preset.ts` にある。

- **生成したスキーマは handler だけ**: `@/api/routes` の `*Schema` を import できるのは handler だけ。usecase / service / domain は、必要な形を自分の `XxxInput` に書く
- **関数の引数は 1 つ**: usecase / service / domain の関数は `input: z.infer<typeof <関数名>Input>` だけを受け取る。`XxxInput` は同じファイルに置く、型のためのスキーマ（検証は handler の `c.req.valid()` で済んでいる）
- **ヘルパー関数は作らない**: `src/` に書く関数は、層の入り口（handler・middleware・usecase・service・domain）と画面の部品だけ。同じ手順が 2 か所に出てきても切り出さず、その場に書く（2 段階目のコードの確認は、`createSessionSecondFactor` と `deleteTotp` の両方に書いてある）
- **handler の入力は 1 つの `data`**: `const data = c.req.valid('json')`。複数あるときは `const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }` と 1 つにまとめる
- **Effect は上から読める形で**: Effect を返す関数は `Effect.fn('<関数名>')(function* (input) { … })`。失敗は `return yield* new XxxError(…)` で上げ、失敗からの立て直しは `const r = yield* Effect.result(…)` と `if (Result.isFailure(r))` で書く。usecase / service / middleware では `.pipe`・`Effect.catchTag`・`Effect.flatMap` などのつなぐ書き方を使わない
- **domain は式で書いた純粋関数**: `export const f = (input) => …`（`function` 宣言は使わない）。今の時刻や乱数は引数で受け取り、同名の `.test.ts` を必ず置く
- **domain は Input と関数の組だけ**: domain のファイルに置くスキーマは、どれか 1 つの関数の `<関数名>Input` だけ（Input 1 つに関数 1 つ）。domain の中では `.parse()` しない。値の検証と正規化は、値が入ってくる境界（リクエストは生成したスキーマ、GitHub / Google の応答は service のスキーマ）で済ませ、domain は検証済みの値を受け取って判断だけをする
- **決まった値は parse しない**: 有効期限などは `src/api/constants` にそのまま書いて import する。1 か所でしか使わない値やスキーマは、その場に書く
- **署名・暗号化・ハッシュを手書きしない**: JWT と JWE は jose（`SignJWT` / `jwtVerify`・`EncryptJWT` / `jwtDecrypt`）、SHA-256 は `hono/utils/crypto`（`sha256`）、Cookie は `hono/cookie`、TOTP は otpauth。`src/api` では `crypto.subtle` と `TextEncoder` を使わない。乱数（`state`・PKCE の verifier・メールのリンクのトークン）だけは用意が無いので `crypto.getRandomValues` を使う

### ブランド（x-brand）を付ける場所

値の取り違え（メールアドレスとパスワード、ユーザー ID とトークンの ID など）を型エラーにするために、zod のブランドを使う。付けるのは「検証して値が生まれる境界」のスキーマだけにする。

| 境界                                                     | ブランド                                                                                                                                                                                                                              | 防ぐこと                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| リクエスト（`main.tsp` の `x-brand` → 生成したスキーマ） | `Email`・`NewUserName`・`NewPassword`・`Password`・`RefreshToken`・`SecondFactorToken`・`EmailVerificationToken`・`PasswordResetToken`・`SecondFactorCode`・`TotpCode`・`DeviceId`・`AuthorizationCode`・`OauthState`・`PkceVerifier` | 検証していない値や、別の項目の値を usecase に渡すこと（登録のトークンをパスワード再設定に使う、など） |
| 検証済みの JWT のクレーム（`services/jwt.ts`）           | `UserId`・`DeviceId`（`sid`）・`RefreshTokenId`                                                                                                                                                                                       | 署名を確かめていない ID や、種類の違う ID で DB を引くこと                                            |
| プロバイダーの応答（`services/github.ts`・`google.ts`）  | `GithubId`・`GoogleSub`・`Email`                                                                                                                                                                                                      | GitHub の ID と Google の `sub` を取り違えること。正規化していないメールアドレスでユーザーを探すこと  |
| パスワードのハッシュ化（`services/passwords.ts`）        | `HashedPassword`                                                                                                                                                                                                                      | ハッシュする前のパスワードを DB に保存すること                                                        |

付けないもの: DB から読んだ値、サーバーが作った ID、日時・秒数・定数、redirect_uri。これらは検証する境界を通らないので、ブランドを付けるには「ラベルを貼るためだけの `.parse()`」が要る。それは書かない（`HashedPassword` だけは例外で、ハッシュした結果を 1 回 parse している。平文を保存する間違いを型で止める価値が大きいため）。

### Effect でのエラー処理

失敗は例外ではなく、型に現れる値（`Schema.TaggedError`）で返す。handler は `Match.exhaustive` で全種類を HTTP の応答に対応させるので、ユースケースが返すエラーを増やすと、対応を書くまで型エラーになる。

| エラー                      | 出どころ                                        | 応答                                                                                                                                   |
| --------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `UnauthorizedError`         | usecase                                         | 401                                                                                                                                    |
| `ForbiddenError`            | usecase（2 段階認証の確認・解除でコードが違う） | 403                                                                                                                                    |
| `ConflictError`             | usecase                                         | 409                                                                                                                                    |
| `TooManyRequestsError`      | usecase（ログインの回数制限、2 段階目のロック） | 429 と `Retry-After`                                                                                                                   |
| `InvalidTokenError`         | service（JWT の検証）・usecase                  | ミドルウェアが 401 にして Cookie を消す。ログアウトでは無視して 204 を返す                                                             |
| `UniqueConstraintError`     | service（D1 の一意制約）                        | usecase が `ConflictError` か読み直しに変える。handler には届かない                                                                    |
| `ForeignKeyConstraintError` | service（D1 の外部キー制約）                    | usecase が `InvalidTokenError` に変える（更新と同時にログアウトされたとき）                                                            |
| `OauthProviderError`        | service（GitHub / Google の応答）               | `/?error=oauth` へリダイレクトし、状態コードと本文をログに出す                                                                         |
| `MailError`                 | service（Resend）                               | 応答は変えない。メールを送る操作はすでに 202 を返しているので、ログに出すだけ。パスワード変更のお知らせは、警告ログを出して 204 のまま |
| `DatabaseError`             | service                                         | 500（原因をログに出す）。日次の処理では、ログに出してから投げ、Cloudflare の実行の記録にも失敗として残す                               |
| 入力の検証の失敗            | `defaultHook`（生成したスキーマ）               | 422                                                                                                                                    |
| 想定外の例外                | —                                               | `app.onError` が 500 にする                                                                                                            |

API が返すエラーの応答は RFC 9457 の problem details（`application/problem+json`）。`hono/csrf` が止めたリクエストだけは、本文が `Forbidden` の 403 になる。OAuth のコールバックは画面遷移なので、`UnauthorizedError` と `ConflictError` も `/?error=oauth` へのリダイレクトにしている。

## DB

![ER](./ER.png)

テーブルごとの列・制約・関係・`CREATE TABLE` と、Drizzle でのクエリの例（送られる SQL も並ぶ）は [docs/README.md](./docs/README.md) にある。`pnpm hekireki` が `schema.prisma` から作る。読むときに注意することが 2 つある。

- クエリは書き方の見本で、アプリが使っている問い合わせではない。`update` の例も出るが、このアプリは UPDATE をしない
- `CREATE TABLE` は Prisma が書くもので、`createdAt` に既定値（`CURRENT_TIMESTAMP`）が付く。実際のテーブルは `pnpm generate` のマイグレーションが作り、既定値は無い。日時は Drizzle が入れる

そーだいさんの 2 つの記事（[参考](#参考)）に沿っている。

- **`users` は INSERT だけ**: 持つのは ID だけで、更新しない。属性は `user_detail`、メールアドレスは `user_email`、ログイン方法は方法ごとのテーブルに置く。増えるのは列ではなくテーブルなので、NULL になる列ができず、`users` を参照しているテーブルにも影響しない
- **状態は、フラグではなくテーブルで表す**: `delete_flag` や `status` のような列を持たない。仮登録は `user_tmp`、有効は `user_active`、退会は `user_leave` の行で、状態が変わるときは行を次のテーブルに移す
- **有効なユーザーを見るときは `user_active` だけを見る**: ログインできるユーザーを読む問い合わせは、ID・メールアドレス・GitHub / Google の ID のどれから探すときも `user_active` と JOIN する。退会したユーザーはそこに居ないので、除く条件を `WHERE` に書く必要がなく、書き忘れて混ざることもない
- **アドレスが登録済みかどうかは `user_email` を見る**: 一意制約があるのがここなので、JOIN せずに確かめる。退会すると行が消えるので、退会した人のアドレスは空いている

```mermaid
stateDiagram-v2
  direction LR
  [*] --> user_tmp: 登録のメールを送る
  user_tmp --> user_active: リンクから登録する
  [*] --> user_active: GitHub / Google で初めてログインする
  user_active --> user_leave: 退会する
  user_leave --> [*]: 日次の処理が users ごと消す
```

```ts
// 有効なユーザーを読む（src/api/services/users.ts の readUserById。2 段階認証の JOIN は省いた）
db.select({ id: userActive.userId, name: userDetail.name, email: userEmail.email })
  .from(userActive)
  .innerJoin(userDetail, eq(userDetail.userId, userActive.userId))
  .innerJoin(userEmail, eq(userEmail.userId, userActive.userId))
  .where(eq(userActive.userId, input.userId))
```

| テーブル                                                                 | 役割                                                                                                                                                             |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                                                                  | 全ユーザーの親。ID と作った日時だけを持ち、INSERT だけを行う                                                                                                     |
| `user_detail`                                                            | ユーザーの属性（名前）。`users` に列を足したくなったら、ここに足す                                                                                               |
| `user_email`                                                             | メールアドレス。ログイン方法とは独立に持つ                                                                                                                       |
| `user_login_hashed_password` / `user_login_github` / `user_login_google` | ログイン方法ごとに 1 テーブル。方法の追加はテーブルの追加で済む                                                                                                  |
| `user_tmp`                                                               | 仮登録。確認待ちのメールアドレスと、リンクのトークンのハッシュ・期限。登録が済むと、そのアドレスの行を消す                                                       |
| `user_active`                                                            | 有効なユーザー。ログインできるユーザーを読む問い合わせは、すべてここを通る                                                                                       |
| `user_leave`                                                             | 退会したユーザー。日次の処理がここを見て、`users` の行を消す                                                                                                     |
| `user_refresh_token_family`                                              | 1 回のログイン = 1 行（系列）。ID はトークンの `sid` で、端末の一覧の 1 台にあたる。ログインしたときの `User-Agent` もここに残す。ログアウトと再利用の検知で消す |
| `user_refresh_token`                                                     | リフレッシュトークンの `jti`。取り替えは UPDATE ではなく次の行の INSERT で表し、一意制約で 1 回に限る                                                            |
| `user_password_reset`                                                    | パスワード再設定のリンク。トークンのハッシュと期限。使うと消す                                                                                                   |
| `user_totp_tmp`                                                          | 確認待ちの 2 段階認証の秘密（暗号化済み）。10 分で期限切れ                                                                                                       |
| `user_totp`                                                              | 確認済みの秘密（暗号化済み）。この行があることが「2 段階認証が有効」を表す（`users` にフラグの列を持たない）                                                     |
| `user_totp_use`                                                          | 受け付けたコードの時間ステップ。`(userId, counter)` の一意制約で、同じコードを 2 回通さない                                                                      |
| `user_totp_failure`                                                      | 2 段階目の間違い。コードを確かめる前に 1 行足し、正しければ消す。15 分以内の行が 5 つあればロックする                                                            |
| `user_totp_recovery_code`                                                | 未使用のリカバリーコードのハッシュ。使うと消す                                                                                                                   |

どのテーブルにも UPDATE はしない。パスワードの変更も、`user_login_hashed_password` の行を消して入れ直す。

### 退会と日次の処理

退会（`DELETE /api/me`）は、1 回のバッチで `user_active` の行を `user_leave` に移す。このとき一緒に消すのは、残しておくと困る行だけ。

| 退会と同時に消す行                        | 理由                                         |
| ----------------------------------------- | -------------------------------------------- |
| `user_refresh_token_family`               | すべての端末のログインを、その場で終わらせる |
| `user_email`                              | 同じアドレスで、また登録できるようにする     |
| `user_login_github` / `user_login_google` | 同じアカウントで、また登録できるようにする   |

名前・パスワードのハッシュ・2 段階認証などの残りは、1 日 1 回の処理（Cron Triggers。日本時間の 3 時）が消す。`user_leave` を見て `users` の行を消すと、子の行も `ON DELETE CASCADE` で一緒に消えるので、テーブルが増えてもこの処理は変わらない。

この処理は、期限の切れた行（`user_tmp`・`user_password_reset`・`user_totp_tmp`・`user_refresh_token_family`）も消す。期限は使うときにも確かめているので、消すのが遅れても、期限の切れた行が使われることはない。

時刻は `cloudflare.config.ts` の `triggers` で決めている。開発中に動かすときは、`pnpm dev` を起動したまま次を呼ぶ。

```bash
curl http://localhost:8787/cdn-cgi/local/scheduled
```

## 画面のスタイル

スタイルは [Tailwind CSS](https://tailwindcss.com) で書く。クラス名をビルド時に読み取り、使った分だけの CSS を出す。見た目は 3 アプリで同じで、違うのは書き方だけ（素の版は [Panda CSS](../zod-openapi-hono-auth/README.md#画面のスタイル)、neverthrow 版は [StyleX](../zod-openapi-hono-auth-neverthrow/README.md#画面のスタイル)）。

```tsx
<h1 className="text-xl leading-tight font-bold">ログイン</h1>
```

- `src/style.css`: デザイントークン（色・余白・角丸・文字）を `@theme` に書く。色は明るい配色と暗い配色の値を `light-dark()` で並べる。Tailwind の既定の色・角丸・文字サイズは消してあるので、ここに無いクラス（`bg-orange-500` など）は CSS にならない
- `src/components/button.tsx`: ボタンの見た目は `variant`（どんな操作か）と `size` だけで決まる。`className` は受け取らない
- `src/features/auth/page-link.tsx`: 画面の中のリンク。ルーターに依存するので `components/` には置かない（`components/` がデータの取得や画面の移動を持たないことは lint が確かめる）
- お知らせ（「退会しました。」など）と退会の確認は、[react-hot-toast](https://react-hot-toast.com) のトーストで出す。キューとタイマーはライブラリに任せ、見た目だけを `src/components/toaster.tsx` で描く
- 文字と背景のコントラストは、どちらの配色でも 4.5:1 以上、入力欄やボタンの枠は 3:1 以上にしている

## テスト

| 種類 | コマンド                       | 確かめること                                                                                                                                                                                                                     |
| ---- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 単体 | `pnpm test`                    | `src/api/domain` の純粋関数（リフレッシュトークンの判定 = 取り替え・猶予・再利用・期限、OAuth の照合とプロフィールの組み立て、メールの文面 = リンク・期限・HTML のエスケープ、2 段階目のコードの種類とロックの判定、端末の名前） |
| E2E  | `pnpm e2e`（リポジトリ直下で） | ビルドした Worker と画面の全体。登録からログイン・2 段階認証・退会までの操作のほか、偽造したトークン、同時に届いたリクエスト、期限切れ、DB やプロバイダーの障害、ほかのサイトからのリクエストも確かめる                          |

- 単体テストは domain だけに置く。分岐は domain の純粋関数に寄せ、usecase には手順だけを書く
- domain 以外の層と画面は E2E が確かめる。カバレッジは画面と Worker の `src/` を合わせて 100% で、下回ると失敗する（生成したファイルは除く）
- E2E は 3 アプリ共通で、リポジトリ直下の [`e2e/`](../../e2e/README.md) にある。`.env` や D1 の準備は要らない

## 含めていないもの

- IP アドレスごとの回数制限。今の制限はメールアドレスごとなので、よくあるパスワード 1 つを大勢のアドレスに試す攻撃は止まらない。また、数えるのは Cloudflare の拠点ごとで、おおよその値になる（2 段階目のロックだけは DB で厳密に数える）
- パスワードの強さの確認。NIST SP 800-63B-4 は、パスワードだけでログインできるなら 15 文字以上にすることと、漏れたことのあるパスワードを断ることを求めている。ここでは 8 文字以上だけを確かめている
- 2 段階認証まわり: リカバリーコードの再発行、TOTP 以外の方法（メールのコード・パスキー）、必須にする設定、有効・無効にしたときのお知らせメール、有効にするときの再認証（パスワードの再入力）、`TOTP_ENCRYPTION_KEY` の入れ替え、認証アプリもリカバリーコードも失くしたときの復旧
- ほかの端末をログアウトさせる前に、もう一度本人か確かめること（[OWASP ASVS 5.0](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md) の 7.5.2 は求めている）。ログイン中の端末を操作できる人なら、パスワードを知らなくても、本人のほかの端末をログアウトさせられる
- 端末の一覧に IP アドレスや場所を出すことと、新しい端末でログインしたときのお知らせメール
- ログイン中のパスワード変更、メールアドレスの変更
- ログイン方法の追加・紐付けの画面
- ログインの履歴。増え続ける記録（イベント）は、RDBMS のテーブルではなくログの基盤に置くほうが向いているので、`user_auth_log` のようなテーブルは作っていない
- CSP などのセキュリティヘッダー

## 参考

- [データベース設計の基本とアジャイル開発 - そーだいが解説する変化に対応する実装（Agile Journey）](https://agilejourney.uzabase.com/entry/2022/07/28/103000): `users` / `user_email` / `user_login_hashed_password` と、ログイン方法をテーブルの追加で増やす設計
- [ユーザ情報を保存する時のテーブル設計（そーだいなるらくがき帳）](https://soudai.hatenablog.com/entry/2018/05/01/204442): `users` は INSERT だけにし、属性（`user_detail`）と状態（`user_tmp` / `user_active` / `user_leave`）を別のテーブルに分ける設計。有効なユーザーは `user_active` だけを見ればよく、退会したユーザーは日次の処理でゆっくり消す
- [JSON Web Tokens - jwt.io](https://www.jwt.io/ja): JWT のデバッガー。トークンを貼ると、ヘッダー（`alg` / `typ` / `kid`）とペイロードを確かめられる
- [Authorization: Bearer を書くのをやめて、DPoPを使おう（Zenn）](https://zenn.dev/indigo_san/articles/dpop-instead-of-bearer): DPoP の仕組みと、どの構成で効くか
- [Effect の LLMS.md](https://github.com/Effect-TS/effect-smol/blob/main/LLMS.md): `Effect.fn` で関数を書く方針
- [resend-local](https://github.com/y-hiraoka/resend-local): Resend の API をローカルで代わりに受けるサーバー。送ったメールをダッシュボードで読める
- [jose](https://github.com/panva/jose): JWT の署名・検証（JWS）と暗号化（JWE）
- [otpauth](https://github.com/hectorm/otpauth) / [uqr](https://github.com/unjs/uqr): TOTP のコードの生成・検証と、QR コードの生成
- [bowser](https://github.com/bowser-js/bowser): `User-Agent` からブラウザと OS の名前を読み取る
- [RFC 6238（TOTP）](https://datatracker.ietf.org/doc/html/rfc6238) / [RFC 8725（JWT のベストプラクティス）](https://datatracker.ietf.org/doc/html/rfc8725)
