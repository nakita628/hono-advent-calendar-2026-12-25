<h1 id="zod-openapi-hono-auth-api">zod-openapi-hono-auth API v1.0.0</h1>

> Scroll down for code samples, example requests and responses. Select a language for code samples from the tabs above or the mobile navigation menu.

# Authentication

* API Key (SessionCookieAuth)
    - Parameter Name: **__Host-access_token**, in: cookie. `__Host-access_token` Cookie のアクセストークンで認証する。EdDSA で署名した JWT（`typ: at+jwt`）
で、有効期限は 5 分（`HttpOnly`・`Secure`・`SameSite=Strict`）。ブラウザが自動で送り、
JavaScript からは読めない。

無い、または期限が切れているときは、サーバーが `__Host-refresh_token` Cookie のリフレッシュ
トークンから新しいものを発行し、2 つの Cookie を付け直してリクエストを続ける。クライアントが
自分でトークンを更新することはない。どちらも `src/api/middleware` の `auth` ミドルウェアが行う。
公開の操作は `@useAuth(NoAuth)` で認証を外す。

<h1 id="zod-openapi-hono-auth-api-email-verifications">email-verifications</h1>

## createEmailVerification

<a id="opIdcreateEmailVerification"></a>

> Code samples

```bash
curl http://localhost:8787/api/email-verifications \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/problem+json' \
  -d '{
    "email": "taro@example.com"
  }'
```

`POST /email-verifications`

登録を始める。アドレスにリンクをメールで送る。リンクを開けることがアドレスの確認になり、
`POST /api/users` がリンクのトークンで登録を終える（24 時間）。

応答はいつも 202 で、何かを調べる前に返す。応答の内容からも、かかった時間からも、その
アドレスが登録済みかどうかは分からない。登録済みのアドレスには、そのことを知らせるメール
（リンク無し）を送る。同じ宛先へ送るのは 1 分に 5 通まで。

> Body parameter

```json
{
  "email": "taro@example.com"
}
```

<h3 id="createemailverification-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|body|body|[CreateEmailVerificationRequest](#schemacreateemailverificationrequest)|true|none|
|» email|body|object|true|登録するメールアドレス。リンクはここに届く|

> Example responses

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="createemailverification-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|202|Accepted|202 Accepted。本文は無い。リクエストは受け付けた。それで始まること（メールの送信）は、応答の<br>後に行う。|None|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|202|Cache-Control|string||1 人のための応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

<h1 id="zod-openapi-hono-auth-api-users">users</h1>

## createUser

<a id="opIdcreateUser"></a>

> Code samples

```bash
curl http://localhost:8787/api/users \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json' \
  -d '{
    "token": "3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b",
    "name": "Taro Yamada",
    "password": "correct-horse-battery-staple"
  }'
```

`POST /users`

メールのリンクのトークンで登録を終え、同時にログインする（アクセストークンとリフレッシュ
トークンの Cookie を付ける）。名前とパスワードは、メールを開いた人がここで決める。ほかの人が
先に決めたパスワードでアカウントが作られることはない。

> Body parameter

```json
{
  "token": "3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b",
  "name": "Taro Yamada",
  "password": "correct-horse-battery-staple"
}
```

<h3 id="createuser-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|body|body|[CreateUserRequest](#schemacreateuserrequest)|true|none|
|» token|body|object|true|メールのリンクのトークン|
|» name|body|object|true|表示名（zod が前後の空白を除く）|
|» password|body|object|true|パスワード|

> Example responses

> 201 Response

```json
{
  "id": "tz4a98xxat96iws9zmbrgj3a",
  "name": "Taro Yamada",
  "email": "taro@example.com",
  "totpEnabled": false
}
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 409 Response

```json
{
  "type": "/problems/conflict",
  "title": "Conflict",
  "status": 409,
  "detail": "このメールアドレスはすでに登録されています。",
  "instance": "/api/users"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="createuser-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|201|Created|201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと<br>リフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で<br>渡す。|[User](#schemauser)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|409|Conflict|409 Conflict（`application/problem+json`）。|[ConflictProblem](#schemaconflictproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|201|Cache-Control|string||ログインの Cookie を付ける応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

<h1 id="zod-openapi-hono-auth-api-password-resets">password-resets</h1>

## createPasswordReset

<a id="opIdcreatePasswordReset"></a>

> Code samples

```bash
curl http://localhost:8787/api/password-resets \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/problem+json' \
  -d '{
    "email": "taro@example.com"
  }'
```

`POST /password-resets`

パスワードの再設定を頼む。そのアドレスにパスワードでログインするアカウントがあれば、リンクを
メールで送る。`PUT /api/password` がリンクのトークンで新しいパスワードを設定する（30 分）。

応答はいつも 202 で、何かを調べる前に返す。応答の内容からも、かかった時間からも、その
アドレスが登録済みかどうかは分からない。同じ宛先へ送るのは 1 分に 5 通まで。

> Body parameter

```json
{
  "email": "taro@example.com"
}
```

<h3 id="createpasswordreset-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|body|body|[CreatePasswordResetRequest](#schemacreatepasswordresetrequest)|true|none|
|» email|body|object|true|アカウントのメールアドレス。リンクはここに届く|

> Example responses

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="createpasswordreset-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|202|Accepted|202 Accepted。本文は無い。リクエストは受け付けた。それで始まること（メールの送信）は、応答の<br>後に行う。|None|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|202|Cache-Control|string||1 人のための応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

<h1 id="zod-openapi-hono-auth-api-password">password</h1>

## updatePassword

<a id="opIdupdatePassword"></a>

> Code samples

```bash
curl http://localhost:8787/api/password \
  -X PUT \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/problem+json' \
  -d '{
    "token": "9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b",
    "password": "correct-horse-battery-staple"
  }'
```

`PUT /password`

メールのリンクのトークンで新しいパスワードを設定する。リンクが使えるのは 1 回だけ。その
ユーザーのログインはすべて終わり、誰もログインしていない状態になる。次のログインでは新しい
パスワードを使い、2 段階認証が有効なら 2 段階目も通る必要がある。

> Body parameter

```json
{
  "token": "9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b",
  "password": "correct-horse-battery-staple"
}
```

<h3 id="updatepassword-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|body|body|[UpdatePasswordRequest](#schemaupdatepasswordrequest)|true|none|
|» token|body|object|true|メールのリンクのトークン|
|» password|body|object|true|新しいパスワード|

> Example responses

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="updatepassword-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|204|No Content|204 No Content。本文は無い。|None|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="success">
This operation does not require authentication
</aside>

<h1 id="zod-openapi-hono-auth-api-session">session</h1>

## createSession

<a id="opIdcreateSession"></a>

> Code samples

```bash
curl http://localhost:8787/api/session \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json' \
  -d '{
    "email": "taro@example.com",
    "password": "correct-horse-battery-staple"
  }'
```

`POST /session`

メールアドレスとパスワードでログインする（アクセストークンとリフレッシュトークンの Cookie を
付ける）。ユーザーが 2 段階認証を有効にしていれば、応答は 202 になり、
`POST /api/session/second-factor` がログインを終える。同じアドレスへの試行は 1 分に 10 回までで、
登録されていないアドレスも同じように数える（429）。

> Body parameter

```json
{
  "email": "taro@example.com",
  "password": "correct-horse-battery-staple"
}
```

<h3 id="createsession-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|body|body|[CreateSessionRequest](#schemacreatesessionrequest)|true|none|
|» email|body|object|true|メールアドレス|
|» password|body|object|true|パスワード|

> Example responses

> 201 Response

```json
{
  "id": "tz4a98xxat96iws9zmbrgj3a",
  "name": "Taro Yamada",
  "email": "taro@example.com",
  "totpEnabled": false
}
```

> 202 Response

```json
{
  "secondFactor": "totp"
}
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 429 Response

```json
{
  "type": "/problems/too-many-requests",
  "title": "Too Many Requests",
  "status": 429,
  "detail": "コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。",
  "instance": "/api/session/second-factor"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="createsession-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|201|Created|201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと<br>リフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で<br>渡す。|[User](#schemauser)|
|202|Accepted|202 Accepted。ログインの 1 段階目は通ったが、ユーザーは 2 段階認証を有効にしている。ログインの<br>Cookie はまだ付けない。2 段階目のトークンを HttpOnly の Cookie（`__Host-second_factor_token`、<br>10 分）で渡し、`POST /api/session/second-factor` がそれを使ってログインを終える。|[SecondFactorChallenge](#schemasecondfactorchallenge)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|429|Too Many Requests|429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が<br>ロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が<br>`Retry-After` ヘッダーに入れる。|[TooManyRequestsProblem](#schematoomanyrequestsproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|201|Cache-Control|string||ログインの Cookie を付ける応答なので、キャッシュさせない|
|202|Cache-Control|string||2 段階目のトークンの Cookie を付ける応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

## deleteSession

<a id="opIddeleteSession"></a>

> Code samples

```bash
curl http://localhost:8787/api/session \
  -X DELETE \
  -H 'Accept: application/problem+json'
```

`DELETE /session`

ログアウトする（リフレッシュトークンのログインを終わらせ、Cookie を消す）。ログインしていなくても成功する。

<h3 id="deletesession-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|__Host-refresh_token|cookie|[RefreshToken](#schemarefreshtoken)|false|リフレッシュトークン（`HttpOnly`・`Secure`・`SameSite=Strict`）|

> Example responses

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="deletesession-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|204|No Content|204 No Content。本文は無い。|None|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="success">
This operation does not require authentication
</aside>

## createSessionSecondFactor

<a id="opIdcreateSessionSecondFactor"></a>

> Code samples

```bash
curl http://localhost:8787/api/session/second-factor \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json' \
  -d '{
    "code": "492039"
  }'
```

`POST /session/second-factor`

ログインの 2 段階目。認証アプリのコードかリカバリーコードを、1 段階目が付けた 2 段階目の
トークンの Cookie と一緒に送る（アクセストークンとリフレッシュトークンの Cookie を付ける）。
コードが使えるのは 1 回だけ。15 分のうちに 5 回間違えると、そのユーザーの 2 段階目を
ロックする（429）。

> Body parameter

```json
{
  "code": "492039"
}
```

<h3 id="createsessionsecondfactor-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|__Host-second_factor_token|cookie|[SecondFactorToken](#schemasecondfactortoken)|false|2 段階目のトークン（`HttpOnly`・`Secure`・`SameSite=Strict`・10 分）|
|body|body|[CreateSessionSecondFactorRequest](#schemacreatesessionsecondfactorrequest)|true|none|
|» code|body|object|true|認証アプリのコード、またはリカバリーコード|

> Example responses

> 201 Response

```json
{
  "id": "tz4a98xxat96iws9zmbrgj3a",
  "name": "Taro Yamada",
  "email": "taro@example.com",
  "totpEnabled": false
}
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 429 Response

```json
{
  "type": "/problems/too-many-requests",
  "title": "Too Many Requests",
  "status": 429,
  "detail": "コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。",
  "instance": "/api/session/second-factor"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="createsessionsecondfactor-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|201|Created|201 Created。ログインしたばかりのユーザーを返す。トークンは本文に入れない。アクセストークンと<br>リフレッシュトークンは HttpOnly の Cookie（`__Host-access_token` と `__Host-refresh_token`）で<br>渡す。|[User](#schemauser)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|429|Too Many Requests|429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が<br>ロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が<br>`Retry-After` ヘッダーに入れる。|[TooManyRequestsProblem](#schematoomanyrequestsproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|201|Cache-Control|string||ログインの Cookie を付ける応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

<h1 id="zod-openapi-hono-auth-api-me">me</h1>

## readMe

<a id="opIdreadMe"></a>

> Code samples

```bash
curl http://localhost:8787/api/me \
  -H 'Accept: application/json' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`GET /me`

ログイン中のユーザーを返す。

> Example responses

> 200 Response

```json
{
  "id": "tz4a98xxat96iws9zmbrgj3a",
  "name": "Taro Yamada",
  "email": "taro@example.com",
  "totpEnabled": false
}
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readme-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|200|OK|200 OK。ログイン中のユーザーを返す。|[User](#schemauser)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|200|Cache-Control|string||1 人のユーザーのための応答なので、キャッシュさせない|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## deleteMe

<a id="opIddeleteMe"></a>

> Code samples

```bash
curl http://localhost:8787/api/me \
  -X DELETE \
  -H 'Accept: application/problem+json' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`DELETE /me`

退会する（そのユーザーのすべてのログインを終わらせ、Cookie を消す）。

> Example responses

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="deleteme-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|204|No Content|204 No Content。本文は無い。|None|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## readMeDevices

<a id="opIdreadMeDevices"></a>

> Code samples

```bash
curl http://localhost:8787/api/me/devices \
  -H 'Accept: application/json' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`GET /me/devices`

ログイン中の端末の一覧を、最後に使った順に返す。期限の切れたログインは入らない。

> Example responses

> 200 Response

```json
[
  {
    "id": "rf9a2b3c4d5e6f7g8h9i0j1k",
    "name": "Chrome（macOS）",
    "createdAt": "2026-12-01T00:00:00.000Z",
    "lastUsedAt": "2026-12-02T00:00:00.000Z",
    "current": true
  }
]
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readmedevices-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|200|OK|200 OK。ログイン中の端末の一覧を返す。|[DeviceList](#schemadevicelist)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|200|Cache-Control|string||1 人のユーザーのための応答なので、キャッシュさせない|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## deleteMeOtherDevices

<a id="opIddeleteMeOtherDevices"></a>

> Code samples

```bash
curl http://localhost:8787/api/me/devices \
  -X DELETE \
  -H 'Accept: application/problem+json' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`DELETE /me/devices`

この端末を除く、すべての端末をログアウトさせる。ほかに端末が無くても成功する。ログアウトさせた
端末は、アクセストークンの期限（最長 5 分）が来るとログインし直しになる。

> Example responses

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="deletemeotherdevices-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|204|No Content|204 No Content。本文は無い。|None|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## deleteMeDevice

<a id="opIddeleteMeDevice"></a>

> Code samples

```bash
curl http://localhost:8787/api/me/devices/rf9a2b3c4d5e6f7g8h9i0j1k \
  -X DELETE \
  -H 'Accept: application/problem+json' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`DELETE /me/devices/{id}`

選んだ端末をログアウトさせる。ほかの人の端末や、もう無い端末の ID を送っても何も起きない
（204）。ログアウトさせた端末は、アクセストークンの期限（最長 5 分）が来るとログインし直しになる。

<h3 id="deletemedevice-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|id|path|[DeviceId](#schemadeviceid)|true|ログアウトさせる端末の ID|

> Example responses

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="deletemedevice-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|204|No Content|204 No Content。本文は無い。|None|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## updateMeTotp

<a id="opIdupdateMeTotp"></a>

> Code samples

```bash
curl http://localhost:8787/api/me/totp \
  -X PUT \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json' \
  -H "Cookie: __Host-access_token=${API_KEY}" \
  -d '{
    "code": "492039"
  }'
```

`PUT /me/totp`

認証アプリのコードで設定を確かめ（アプリが秘密を持っていることの証明になる）、2 段階認証を
有効にする。応答はリカバリーコード。

> Body parameter

```json
{
  "code": "492039"
}
```

<h3 id="updatemetotp-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|body|body|[UpdateMeTotpRequest](#schemaupdatemetotprequest)|true|none|
|» code|body|object|true|設定したばかりの認証アプリのコード|

> Example responses

> 200 Response

```json
{
  "recoveryCodes": [
    "JBSW-Y3DP-EHPK-3PXP",
    "KRSX-G5BA-ONSW-G4TF"
  ]
}
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 403 Response

```json
{
  "type": "/problems/forbidden",
  "title": "Forbidden",
  "status": 403,
  "detail": "コードが違います。",
  "instance": "/api/me/totp"
}
```

> 409 Response

```json
{
  "type": "/problems/conflict",
  "title": "Conflict",
  "status": 409,
  "detail": "このメールアドレスはすでに登録されています。",
  "instance": "/api/users"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="updatemetotp-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|200|OK|200 OK。リカバリーコードを返す。見せるのはこの 1 回だけで、サーバーはハッシュしか持たない。|[RecoveryCodes](#schemarecoverycodes)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|403|Forbidden|403 Forbidden（`application/problem+json`）。|[ForbiddenProblem](#schemaforbiddenproblem)|
|409|Conflict|409 Conflict（`application/problem+json`）。|[ConflictProblem](#schemaconflictproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|200|Cache-Control|string||コードを見せるのは 1 回だけなので、キャッシュさせない|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## createMeTotp

<a id="opIdcreateMeTotp"></a>

> Code samples

```bash
curl http://localhost:8787/api/me/totp \
  -X POST \
  -H 'Accept: application/json' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`POST /me/totp`

2 段階認証の設定を始める。認証アプリ（TOTP）に入れる秘密を発行する。`PUT /api/me/totp` が
コードで設定を確かめるまで（10 分）、ログインは何も変わらない。もう一度始めると、秘密は
新しいものに置き換わる。

> Example responses

> 201 Response

```json
{
  "secret": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  "uri": "otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30"
}
```

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 409 Response

```json
{
  "type": "/problems/conflict",
  "title": "Conflict",
  "status": 409,
  "detail": "このメールアドレスはすでに登録されています。",
  "instance": "/api/users"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="createmetotp-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|201|Created|201 Created。設定の秘密を返す。|[TotpSetup](#schematotpsetup)|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|409|Conflict|409 Conflict（`application/problem+json`）。|[ConflictProblem](#schemaconflictproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|201|Cache-Control|string||秘密を見せるのは 1 回だけなので、キャッシュさせない|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

## deleteMeTotp

<a id="opIddeleteMeTotp"></a>

> Code samples

```bash
curl http://localhost:8787/api/me/totp \
  -X DELETE \
  -H 'Accept: application/problem+json' \
  -H 'Second-Factor-Code: 492039' \
  -H "Cookie: __Host-access_token=${API_KEY}"
```

`DELETE /me/totp`

2 段階認証を無効にする。ログインしているだけでは足りず、認証アプリのコードかリカバリー
コードが要る。15 分のうちに 5 回間違えるとロックする（429）。

<h3 id="deletemetotp-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|Second-Factor-Code|header|[SecondFactorCode](#schemasecondfactorcode)|true|認証アプリのコード、またはリカバリーコード。DELETE には本文が無いので、ヘッダーで送る|

> Example responses

> 401 Response

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

> 403 Response

```json
{
  "type": "/problems/forbidden",
  "title": "Forbidden",
  "status": 403,
  "detail": "コードが違います。",
  "instance": "/api/me/totp"
}
```

> 409 Response

```json
{
  "type": "/problems/conflict",
  "title": "Conflict",
  "status": 409,
  "detail": "このメールアドレスはすでに登録されています。",
  "instance": "/api/users"
}
```

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 429 Response

```json
{
  "type": "/problems/too-many-requests",
  "title": "Too Many Requests",
  "status": 429,
  "detail": "コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。",
  "instance": "/api/session/second-factor"
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="deletemetotp-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|204|No Content|204 No Content。本文は無い。|None|
|401|Unauthorized|401 Unauthorized（`application/problem+json`）。|[UnauthorizedProblem](#schemaunauthorizedproblem)|
|403|Forbidden|403 Forbidden（`application/problem+json`）。|[ForbiddenProblem](#schemaforbiddenproblem)|
|409|Conflict|409 Conflict（`application/problem+json`）。|[ConflictProblem](#schemaconflictproblem)|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|429|Too Many Requests|429 Too Many Requests（`application/problem+json`）。15 分のうちに 5 回コードを間違えて 2 段階目が<br>ロックされているか、同じアドレスへのログインの試行が 1 分に 10 回を超えた。待つ秒数は handler が<br>`Retry-After` ヘッダーに入れる。|[TooManyRequestsProblem](#schematoomanyrequestsproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="warning">
To perform this operation, you must be authenticated by means of one of the following methods:
SessionCookieAuth
</aside>

<h1 id="zod-openapi-hono-auth-api-oauth">oauth</h1>

## readOauthGithubAuthorization

<a id="opIdreadOauthGithubAuthorization"></a>

> Code samples

```bash
curl http://localhost:8787/api/oauth/github \
  -H 'Accept: application/problem+json'
```

`GET /oauth/github`

GitHub ログインを始める。`state` と PKCE の verifier を Cookie に入れ、GitHub の認可画面へ
リダイレクトする。

> Example responses

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readoauthgithubauthorization-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|302|Found|別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。|None|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|302|Cache-Control|string||ログインの途中の応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

## readOauthGithubCallback

<a id="opIdreadOauthGithubCallback"></a>

> Code samples

```bash
curl http://localhost:8787/api/oauth/github/callback \
  -H 'Accept: application/problem+json'
```

`GET /oauth/github/callback`

GitHub からのコールバック。`state` を確かめ、`code` をプロフィールに交換してログインする
（アクセストークンとリフレッシュトークンの Cookie を付ける）。成功したら `/` へ、失敗したら
`/?error=oauth` へリダイレクトする。ユーザーが 2 段階認証を有効にしていれば、代わりに
2 段階目のトークンの Cookie を付け、`/second-factor` へリダイレクトする。

<h3 id="readoauthgithubcallback-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|code|query|[AuthorizationCode](#schemaauthorizationcode)|false|GitHub が発行した認可コード|
|state|query|[OauthState](#schemaoauthstate)|false|認可リクエストの `state`|
|__Host-oauth_state|cookie|[OauthState](#schemaoauthstate)|false|認可リクエストの `state`|
|__Host-oauth_verifier|cookie|[PkceVerifier](#schemapkceverifier)|false|PKCE の verifier|

> Example responses

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readoauthgithubcallback-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|302|Found|別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。|None|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|302|Cache-Control|string||ログインの途中の応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

## readOauthGoogleAuthorization

<a id="opIdreadOauthGoogleAuthorization"></a>

> Code samples

```bash
curl http://localhost:8787/api/oauth/google \
  -H 'Accept: application/problem+json'
```

`GET /oauth/google`

Google ログインを始める。`state` と PKCE の verifier を Cookie に入れ、Google の認可画面へ
リダイレクトする。

> Example responses

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readoauthgoogleauthorization-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|302|Found|別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。|None|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|302|Cache-Control|string||ログインの途中の応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

## readOauthGoogleCallback

<a id="opIdreadOauthGoogleCallback"></a>

> Code samples

```bash
curl http://localhost:8787/api/oauth/google/callback \
  -H 'Accept: application/problem+json'
```

`GET /oauth/google/callback`

Google からのコールバック。`state` を確かめ、`code` をプロフィールに交換してログインする
（アクセストークンとリフレッシュトークンの Cookie を付ける）。成功したら `/` へ、失敗したら
`/?error=oauth` へリダイレクトする。ユーザーが 2 段階認証を有効にしていれば、代わりに
2 段階目のトークンの Cookie を付け、`/second-factor` へリダイレクトする。

<h3 id="readoauthgooglecallback-parameters">Parameters</h3>

|Name|In|Type|Required|Description|
|---|---|---|---|---|
|code|query|[AuthorizationCode](#schemaauthorizationcode)|false|Google が発行した認可コード|
|state|query|[OauthState](#schemaoauthstate)|false|認可リクエストの `state`|
|__Host-oauth_state|cookie|[OauthState](#schemaoauthstate)|false|認可リクエストの `state`|
|__Host-oauth_verifier|cookie|[PkceVerifier](#schemapkceverifier)|false|PKCE の verifier|

> Example responses

> 422 Response

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readoauthgooglecallback-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|302|Found|別の URL へのリダイレクト（302 Found）。行き先は handler が `Location` ヘッダーに入れる。|None|
|422|Unprocessable Entity|422 Unprocessable Entity（`application/problem+json`）。defaultHook が返す。|[ValidationProblem](#schemavalidationproblem)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

### Response Headers

|Status|Header|Type|Format|Description|
|---|---|---|---|---|
|302|Cache-Control|string||ログインの途中の応答なので、キャッシュさせない|

<aside class="success">
This operation does not require authentication
</aside>

<h1 id="zod-openapi-hono-auth-api-jwks">jwks</h1>

## readJwks

<a id="opIdreadJwks"></a>

> Code samples

```bash
curl http://localhost:8787/api/.well-known/jwks.json \
  -H 'Accept: application/json'
```

`GET /.well-known/jwks.json`

アクセストークンとリフレッシュトークンの署名を検証する公開鍵を返す。

> Example responses

> 200 Response

```json
{
  "keys": [
    {
      "kty": "OKP",
      "crv": "Ed25519",
      "x": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
      "kid": "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs",
      "use": "sig",
      "alg": "EdDSA"
    }
  ]
}
```

> 500 Response

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

<h3 id="readjwks-responses">Responses</h3>

|Status|Meaning|Description|Schema|
|---|---|---|---|
|200|OK|200 OK。公開鍵のセットを返す。|[Jwks](#schemajwks)|
|500|Internal Server Error|500 Internal Server Error（`application/problem+json`）。app.onError が返す。|[InternalServerProblem](#schemainternalserverproblem)|

<aside class="success">
This operation does not require authentication
</aside>

# Schemas

<h2 id="tocS_ValidationIssue">ValidationIssue</h2>
<!-- backwards compatibility -->
<a id="schemavalidationissue"></a>
<a id="schema_ValidationIssue"></a>
<a id="tocSvalidationissue"></a>
<a id="tocsvalidationissue"></a>

```json
{
  "field": "email",
  "message": "メールアドレスの形式が正しくありません"
}
```

検証に通らなかった項目。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|field|string|true|none|問題のある項目のパス|
|message|string|true|none|何が問題か|

<h2 id="tocS_ValidationIssueList">ValidationIssueList</h2>
<!-- backwards compatibility -->
<a id="schemavalidationissuelist"></a>
<a id="schema_ValidationIssueList"></a>
<a id="tocSvalidationissuelist"></a>
<a id="tocsvalidationissuelist"></a>

```json
[
  {
    "field": "email",
    "message": "メールアドレスの形式が正しくありません"
  }
]
```

検証に通らなかった項目の一覧。

<h2 id="tocS_ValidationProblem">ValidationProblem</h2>
<!-- backwards compatibility -->
<a id="schemavalidationproblem"></a>
<a id="schema_ValidationProblem"></a>
<a id="tocSvalidationproblem"></a>
<a id="tocsvalidationproblem"></a>

```json
{
  "type": "/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "リクエストの検証に失敗しました。問題のある項目は `errors` を見てください。",
  "instance": "/api/users",
  "errors": [
    {
      "field": "email",
      "message": "メールアドレスの形式が正しくありません"
    }
  ]
}
```

検証に通らなかったリクエストの problem details（RFC 9457）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|type|string|true|none|問題の種類の識別子（相対 URI 参照）|
|title|string|true|none|問題の種類の短い要約|
|status|number|true|none|HTTP のステータスコード（RFC 9457 に従って本文にも入れる）|
|detail|string|true|none|今回の問題の説明|
|instance|string|true|none|今回の問題の URI 参照（リクエストのパス）|
|errors|[ValidationIssueList](#schemavalidationissuelist)|true|none|問題のある項目|

#### Enumerated Values

|Property|Value|
|---|---|
|type|/problems/validation-failed|
|title|Validation Failed|
|status|422|

<h2 id="tocS_InternalServerProblem">InternalServerProblem</h2>
<!-- backwards compatibility -->
<a id="schemainternalserverproblem"></a>
<a id="schema_InternalServerProblem"></a>
<a id="tocSinternalserverproblem"></a>
<a id="tocsinternalserverproblem"></a>

```json
{
  "type": "/problems/internal-server-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "予期しないエラーが発生しました。",
  "instance": "/api/me"
}
```

サーバーの想定外の失敗に対する problem details（RFC 9457）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|type|string|true|none|問題の種類の識別子（相対 URI 参照）|
|title|string|true|none|問題の種類の短い要約|
|status|number|true|none|HTTP のステータスコード（RFC 9457 に従って本文にも入れる）|
|detail|string|true|none|今回の問題の説明|
|instance|string|true|none|今回の問題の URI 参照（リクエストのパス）|

#### Enumerated Values

|Property|Value|
|---|---|
|type|/problems/internal-server-error|
|title|Internal Server Error|
|status|500|

<h2 id="tocS_email">email</h2>
<!-- backwards compatibility -->
<a id="schemaemail"></a>
<a id="schema_email"></a>
<a id="tocSemail"></a>
<a id="tocsemail"></a>

```json
"taro@example.com"
```

メールアドレス（RFC の形式、254 文字以内）。zod が前後の空白を除き、小文字にする。

<h2 id="tocS_CreateEmailVerificationRequest">CreateEmailVerificationRequest</h2>
<!-- backwards compatibility -->
<a id="schemacreateemailverificationrequest"></a>
<a id="schema_CreateEmailVerificationRequest"></a>
<a id="tocScreateemailverificationrequest"></a>
<a id="tocscreateemailverificationrequest"></a>

```json
{
  "email": "taro@example.com"
}
```

登録を始める入力。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|email|object|true|none|登録するメールアドレス。リンクはここに届く|

<h2 id="tocS_UserId">UserId</h2>
<!-- backwards compatibility -->
<a id="schemauserid"></a>
<a id="schema_UserId"></a>
<a id="tocSuserid"></a>
<a id="tocsuserid"></a>

```json
"tz4a98xxat96iws9zmbrgj3a"
```

ユーザー ID（サーバーが発行する cuid2）。

<h2 id="tocS_UserName">UserName</h2>
<!-- backwards compatibility -->
<a id="schemausername"></a>
<a id="schema_UserName"></a>
<a id="tocSusername"></a>
<a id="tocsusername"></a>

```json
"Taro Yamada"
```

表示名。

<h2 id="tocS_User">User</h2>
<!-- backwards compatibility -->
<a id="schemauser"></a>
<a id="schema_User"></a>
<a id="tocSuser"></a>
<a id="tocsuser"></a>

```json
{
  "id": "tz4a98xxat96iws9zmbrgj3a",
  "name": "Taro Yamada",
  "email": "taro@example.com",
  "totpEnabled": false
}
```

ログイン中のユーザー。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|id|object|true|none|ユーザー ID|
|name|object|true|none|表示名|
|email|object|true|none|メールアドレス|
|totpEnabled|boolean|true|none|2 段階認証が有効か（有効なら、ログインに認証アプリのコードも要る）|

<h2 id="tocS_UnauthorizedProblem">UnauthorizedProblem</h2>
<!-- backwards compatibility -->
<a id="schemaunauthorizedproblem"></a>
<a id="schema_UnauthorizedProblem"></a>
<a id="tocSunauthorizedproblem"></a>
<a id="tocsunauthorizedproblem"></a>

```json
{
  "type": "/problems/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "ログインしていません。",
  "instance": "/api/me"
}
```

認証に失敗した、またはログインしていないときの problem details（RFC 9457）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|type|string|true|none|問題の種類の識別子（相対 URI 参照）|
|title|string|true|none|問題の種類の短い要約|
|status|number|true|none|HTTP のステータスコード（RFC 9457 に従って本文にも入れる）|
|detail|string|true|none|今回の問題の説明|
|instance|string|true|none|今回の問題の URI 参照（リクエストのパス）|

#### Enumerated Values

|Property|Value|
|---|---|
|type|/problems/unauthorized|
|title|Unauthorized|
|status|401|

<h2 id="tocS_ConflictProblem">ConflictProblem</h2>
<!-- backwards compatibility -->
<a id="schemaconflictproblem"></a>
<a id="schema_ConflictProblem"></a>
<a id="tocSconflictproblem"></a>
<a id="tocsconflictproblem"></a>

```json
{
  "type": "/problems/conflict",
  "title": "Conflict",
  "status": 409,
  "detail": "このメールアドレスはすでに登録されています。",
  "instance": "/api/users"
}
```

いまの状態に合わないリクエストに対する problem details（RFC 9457）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|type|string|true|none|問題の種類の識別子（相対 URI 参照）|
|title|string|true|none|問題の種類の短い要約|
|status|number|true|none|HTTP のステータスコード（RFC 9457 に従って本文にも入れる）|
|detail|string|true|none|今回の問題の説明|
|instance|string|true|none|今回の問題の URI 参照（リクエストのパス）|

#### Enumerated Values

|Property|Value|
|---|---|
|type|/problems/conflict|
|title|Conflict|
|status|409|

<h2 id="tocS_EmailVerificationToken">EmailVerificationToken</h2>
<!-- backwards compatibility -->
<a id="schemaemailverificationtoken"></a>
<a id="schema_EmailVerificationToken"></a>
<a id="tocSemailverificationtoken"></a>
<a id="tocsemailverificationtoken"></a>

```json
"3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b"
```

登録のメールのリンクに入れるトークン（256bit の乱数を 16 進で表したもの）。これを持っている人は
そのアドレスのメールを読める人なので、アドレスの確認になる。サーバーが保存するのは SHA-256
ハッシュだけ。

<h2 id="tocS_NewUserName">NewUserName</h2>
<!-- backwards compatibility -->
<a id="schemanewusername"></a>
<a id="schema_NewUserName"></a>
<a id="tocSnewusername"></a>
<a id="tocsnewusername"></a>

```json
"Taro Yamada"
```

登録時の表示名（1〜50 文字。zod が前後の空白を除く）。

<h2 id="tocS_NewPassword">NewPassword</h2>
<!-- backwards compatibility -->
<a id="schemanewpassword"></a>
<a id="schema_NewPassword"></a>
<a id="tocSnewpassword"></a>
<a id="tocsnewpassword"></a>

```json
"correct-horse-battery-staple"
```

登録時の平文のパスワード（8〜72 文字、かつ UTF-8 で 72 バイト以内。bcrypt が先頭の 72 バイトしか読まないため）。

<h2 id="tocS_CreateUserRequest">CreateUserRequest</h2>
<!-- backwards compatibility -->
<a id="schemacreateuserrequest"></a>
<a id="schema_CreateUserRequest"></a>
<a id="tocScreateuserrequest"></a>
<a id="tocscreateuserrequest"></a>

```json
{
  "token": "3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b",
  "name": "Taro Yamada",
  "password": "correct-horse-battery-staple"
}
```

登録を終える入力。メールアドレスは無い。リンクを送った先のアドレスで登録する。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|token|object|true|none|メールのリンクのトークン|
|name|object|true|none|表示名（zod が前後の空白を除く）|
|password|object|true|none|パスワード|

<h2 id="tocS_CreatePasswordResetRequest">CreatePasswordResetRequest</h2>
<!-- backwards compatibility -->
<a id="schemacreatepasswordresetrequest"></a>
<a id="schema_CreatePasswordResetRequest"></a>
<a id="tocScreatepasswordresetrequest"></a>
<a id="tocscreatepasswordresetrequest"></a>

```json
{
  "email": "taro@example.com"
}
```

パスワードの再設定を頼む入力。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|email|object|true|none|アカウントのメールアドレス。リンクはここに届く|

<h2 id="tocS_PasswordResetToken">PasswordResetToken</h2>
<!-- backwards compatibility -->
<a id="schemapasswordresettoken"></a>
<a id="schema_PasswordResetToken"></a>
<a id="tocSpasswordresettoken"></a>
<a id="tocspasswordresettoken"></a>

```json
"9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b"
```

パスワード再設定のメールのリンクに入れるトークン（256bit の乱数を 16 進で表したもの）。使えるのは
1 回だけで、有効期限は 30 分。サーバーが保存するのは SHA-256 ハッシュだけ。

<h2 id="tocS_UpdatePasswordRequest">UpdatePasswordRequest</h2>
<!-- backwards compatibility -->
<a id="schemaupdatepasswordrequest"></a>
<a id="schema_UpdatePasswordRequest"></a>
<a id="tocSupdatepasswordrequest"></a>
<a id="tocsupdatepasswordrequest"></a>

```json
{
  "token": "9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b",
  "password": "correct-horse-battery-staple"
}
```

新しいパスワードを設定する入力。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|token|object|true|none|メールのリンクのトークン|
|password|object|true|none|新しいパスワード|

<h2 id="tocS_SecondFactorChallenge">SecondFactorChallenge</h2>
<!-- backwards compatibility -->
<a id="schemasecondfactorchallenge"></a>
<a id="schema_SecondFactorChallenge"></a>
<a id="tocSsecondfactorchallenge"></a>
<a id="tocssecondfactorchallenge"></a>

```json
{
  "secondFactor": "totp"
}
```

1 段階目を通ったログインに、まだ残っていること。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|secondFactor|string|true|none|2 段階目: 認証アプリのコード（またはリカバリーコード）|

#### Enumerated Values

|Property|Value|
|---|---|
|secondFactor|totp|

<h2 id="tocS_TooManyRequestsProblem">TooManyRequestsProblem</h2>
<!-- backwards compatibility -->
<a id="schematoomanyrequestsproblem"></a>
<a id="schema_TooManyRequestsProblem"></a>
<a id="tocStoomanyrequestsproblem"></a>
<a id="tocstoomanyrequestsproblem"></a>

```json
{
  "type": "/problems/too-many-requests",
  "title": "Too Many Requests",
  "status": 429,
  "detail": "コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。",
  "instance": "/api/session/second-factor"
}
```

試行が多すぎるときの problem details（RFC 9457）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|type|string|true|none|問題の種類の識別子（相対 URI 参照）|
|title|string|true|none|問題の種類の短い要約|
|status|number|true|none|HTTP のステータスコード（RFC 9457 に従って本文にも入れる）|
|detail|string|true|none|今回の問題の説明|
|instance|string|true|none|今回の問題の URI 参照（リクエストのパス）|

#### Enumerated Values

|Property|Value|
|---|---|
|type|/problems/too-many-requests|
|title|Too Many Requests|
|status|429|

<h2 id="tocS_Password">Password</h2>
<!-- backwards compatibility -->
<a id="schemapassword"></a>
<a id="schema_Password"></a>
<a id="tocSpassword"></a>
<a id="tocspassword"></a>

```json
"correct-horse-battery-staple"
```

ログイン時の平文のパスワード（72 文字以内、かつ UTF-8 で 72 バイト以内）。

<h2 id="tocS_CreateSessionRequest">CreateSessionRequest</h2>
<!-- backwards compatibility -->
<a id="schemacreatesessionrequest"></a>
<a id="schema_CreateSessionRequest"></a>
<a id="tocScreatesessionrequest"></a>
<a id="tocscreatesessionrequest"></a>

```json
{
  "email": "taro@example.com",
  "password": "correct-horse-battery-staple"
}
```

ログインの入力。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|email|object|true|none|メールアドレス|
|password|object|true|none|パスワード|

<h2 id="tocS_SecondFactorToken">SecondFactorToken</h2>
<!-- backwards compatibility -->
<a id="schemasecondfactortoken"></a>
<a id="schema_SecondFactorToken"></a>
<a id="tocSsecondfactortoken"></a>
<a id="tocssecondfactortoken"></a>

```json
"eyJhbGciOiJFZERTQSIsInR5cCI6IjJmYStqd3QiLCJraWQiOiIxIn0.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl"
```

2 段階目のトークン: EdDSA で署名した JWT（`typ: 2fa+jwt`）。ログインの 1 段階目（パスワード・
GitHub・Google）を通り、2 段階目を待っていることを表す。有効期限は 10 分で、HttpOnly の Cookie で
だけ運ばれる。これだけではログインにならない。`typ` と `aud` がほかのトークンと違う。

<h2 id="tocS_SecondFactorCode">SecondFactorCode</h2>
<!-- backwards compatibility -->
<a id="schemasecondfactorcode"></a>
<a id="schema_SecondFactorCode"></a>
<a id="tocSsecondfactorcode"></a>
<a id="tocssecondfactorcode"></a>

```json
"492039"
```

2 段階目を通すもの: 認証アプリのコード（6 桁の数字）か、リカバリーコード（4 文字 × 4 組）。
zod が前後の空白を除き、大文字にする。

<h2 id="tocS_CreateSessionSecondFactorRequest">CreateSessionSecondFactorRequest</h2>
<!-- backwards compatibility -->
<a id="schemacreatesessionsecondfactorrequest"></a>
<a id="schema_CreateSessionSecondFactorRequest"></a>
<a id="tocScreatesessionsecondfactorrequest"></a>
<a id="tocscreatesessionsecondfactorrequest"></a>

```json
{
  "code": "492039"
}
```

ログインの 2 段階目の入力。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|code|object|true|none|認証アプリのコード、またはリカバリーコード|

<h2 id="tocS_RefreshToken">RefreshToken</h2>
<!-- backwards compatibility -->
<a id="schemarefreshtoken"></a>
<a id="schema_RefreshToken"></a>
<a id="tocSrefreshtoken"></a>
<a id="tocsrefreshtoken"></a>

```json
"eyJhbGciOiJFZERTQSIsInR5cCI6InJ0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl"
```

リフレッシュトークン: EdDSA で署名した JWT（`typ: rt+jwt`）。1 回のログイン（`sid`）と、その
ログインの中の 1 つのトークン（`jti`）を指す。HttpOnly の Cookie でだけ運ばれる。

<h2 id="tocS_DeviceId">DeviceId</h2>
<!-- backwards compatibility -->
<a id="schemadeviceid"></a>
<a id="schema_DeviceId"></a>
<a id="tocSdeviceid"></a>
<a id="tocsdeviceid"></a>

```json
"rf9a2b3c4d5e6f7g8h9i0j1k"
```

ログイン中の端末の ID（サーバーが発行する cuid2）。

<h2 id="tocS_Device">Device</h2>
<!-- backwards compatibility -->
<a id="schemadevice"></a>
<a id="schema_Device"></a>
<a id="tocSdevice"></a>
<a id="tocsdevice"></a>

```json
{
  "id": "rf9a2b3c4d5e6f7g8h9i0j1k",
  "name": "Chrome（macOS）",
  "createdAt": "2026-12-01T00:00:00.000Z",
  "lastUsedAt": "2026-12-02T00:00:00.000Z",
  "current": true
}
```

ログイン中の端末。ログイン 1 回を 1 台と数えるので、同じ機械でもブラウザが違えば別の端末になる。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|id|object|true|none|端末 ID|
|name|string|true|none|ブラウザと OS の名前（User-Agent から作る。分からなければ「不明な端末」）|
|createdAt|string(date-time)|true|none|ログインした日時（ISO 8601）|
|lastUsedAt|string(date-time)|true|none|最後に使った日時（ISO 8601）|
|current|boolean|true|none|この端末か|

<h2 id="tocS_DeviceList">DeviceList</h2>
<!-- backwards compatibility -->
<a id="schemadevicelist"></a>
<a id="schema_DeviceList"></a>
<a id="tocSdevicelist"></a>
<a id="tocsdevicelist"></a>

```json
[
  {
    "id": "rf9a2b3c4d5e6f7g8h9i0j1k",
    "name": "Chrome（macOS）",
    "createdAt": "2026-12-01T00:00:00.000Z",
    "lastUsedAt": "2026-12-02T00:00:00.000Z",
    "current": true
  }
]
```

ログイン中の端末の一覧（最後に使った順）。

<h2 id="tocS_TotpSecret">TotpSecret</h2>
<!-- backwards compatibility -->
<a id="schematotpsecret"></a>
<a id="schema_TotpSecret"></a>
<a id="tocStotpsecret"></a>
<a id="tocstotpsecret"></a>

```json
"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
```

認証アプリがコードを作るもとになる秘密（160bit の乱数を base32 で表したもの）。設定の途中で 1 回だけ見せる。

<h2 id="tocS_TotpUri">TotpUri</h2>
<!-- backwards compatibility -->
<a id="schematotpuri"></a>
<a id="schema_TotpUri"></a>
<a id="tocStotpuri"></a>
<a id="tocstotpuri"></a>

```json
"otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30"
```

秘密を鍵 URI（`otpauth://totp/...`）にしたもの。認証アプリは QR コードからこれを読む。

<h2 id="tocS_TotpSetup">TotpSetup</h2>
<!-- backwards compatibility -->
<a id="schematotpsetup"></a>
<a id="schema_TotpSetup"></a>
<a id="tocStotpsetup"></a>
<a id="tocstotpsetup"></a>

```json
{
  "secret": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  "uri": "otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6&period=30"
}
```

2 段階認証の設定で、認証アプリに入れる秘密。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|secret|object|true|none|秘密。認証アプリに手で入力するときに使う|
|uri|object|true|none|秘密の鍵 URI。QR コードにして見せる|

<h2 id="tocS_RecoveryCode">RecoveryCode</h2>
<!-- backwards compatibility -->
<a id="schemarecoverycode"></a>
<a id="schema_RecoveryCode"></a>
<a id="tocSrecoverycode"></a>
<a id="tocsrecoverycode"></a>

```json
"JBSW-Y3DP-EHPK-3PXP"
```

リカバリーコード: 認証アプリのコードの代わりに、1 回だけログインできる（80bit の乱数を base32 で表したもの）。

<h2 id="tocS_RecoveryCodeList">RecoveryCodeList</h2>
<!-- backwards compatibility -->
<a id="schemarecoverycodelist"></a>
<a id="schema_RecoveryCodeList"></a>
<a id="tocSrecoverycodelist"></a>
<a id="tocsrecoverycodelist"></a>

```json
[
  "JBSW-Y3DP-EHPK-3PXP"
]
```

リカバリーコードの一覧。

<h2 id="tocS_RecoveryCodes">RecoveryCodes</h2>
<!-- backwards compatibility -->
<a id="schemarecoverycodes"></a>
<a id="schema_RecoveryCodes"></a>
<a id="tocSrecoverycodes"></a>
<a id="tocsrecoverycodes"></a>

```json
{
  "recoveryCodes": [
    "JBSW-Y3DP-EHPK-3PXP",
    "KRSX-G5BA-ONSW-G4TF"
  ]
}
```

2 段階認証を有効にしたばかりのユーザーのリカバリーコード。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|recoveryCodes|[RecoveryCodeList](#schemarecoverycodelist)|true|none|10 個のコード。それぞれ、認証アプリのコードの代わりに 1 回だけログインできる|

<h2 id="tocS_ForbiddenProblem">ForbiddenProblem</h2>
<!-- backwards compatibility -->
<a id="schemaforbiddenproblem"></a>
<a id="schema_ForbiddenProblem"></a>
<a id="tocSforbiddenproblem"></a>
<a id="tocsforbiddenproblem"></a>

```json
{
  "type": "/problems/forbidden",
  "title": "Forbidden",
  "status": 403,
  "detail": "コードが違います。",
  "instance": "/api/me/totp"
}
```

ログイン中だが、コードが正しくないときの problem details（RFC 9457）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|type|string|true|none|問題の種類の識別子（相対 URI 参照）|
|title|string|true|none|問題の種類の短い要約|
|status|number|true|none|HTTP のステータスコード（RFC 9457 に従って本文にも入れる）|
|detail|string|true|none|今回の問題の説明|
|instance|string|true|none|今回の問題の URI 参照（リクエストのパス）|

#### Enumerated Values

|Property|Value|
|---|---|
|type|/problems/forbidden|
|title|Forbidden|
|status|403|

<h2 id="tocS_TotpCode">TotpCode</h2>
<!-- backwards compatibility -->
<a id="schematotpcode"></a>
<a id="schema_TotpCode"></a>
<a id="tocStotpcode"></a>
<a id="tocstotpcode"></a>

```json
"492039"
```

認証アプリのコード（RFC 6238 の TOTP。30 秒ごとに変わる 6 桁の数字。zod が前後の空白を除く）。

<h2 id="tocS_UpdateMeTotpRequest">UpdateMeTotpRequest</h2>
<!-- backwards compatibility -->
<a id="schemaupdatemetotprequest"></a>
<a id="schema_UpdateMeTotpRequest"></a>
<a id="tocSupdatemetotprequest"></a>
<a id="tocsupdatemetotprequest"></a>

```json
{
  "code": "492039"
}
```

2 段階認証の設定を確かめる入力。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|code|object|true|none|設定したばかりの認証アプリのコード|

<h2 id="tocS_AuthorizationCode">AuthorizationCode</h2>
<!-- backwards compatibility -->
<a id="schemaauthorizationcode"></a>
<a id="schema_AuthorizationCode"></a>
<a id="tocSauthorizationcode"></a>
<a id="tocsauthorizationcode"></a>

```json
"a1b2c3d4e5"
```

プロバイダーが発行した認可コード。

<h2 id="tocS_OauthState">OauthState</h2>
<!-- backwards compatibility -->
<a id="schemaoauthstate"></a>
<a id="schema_OauthState"></a>
<a id="tocSoauthstate"></a>
<a id="tocsoauthstate"></a>

```json
"6a1f3c0e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a"
```

認可リクエストの `state`（CSRF 対策の 256bit の乱数）。

<h2 id="tocS_PkceVerifier">PkceVerifier</h2>
<!-- backwards compatibility -->
<a id="schemapkceverifier"></a>
<a id="schema_PkceVerifier"></a>
<a id="tocSpkceverifier"></a>
<a id="tocspkceverifier"></a>

```json
"2c7f9e1a3b5d7f0c2e4a6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a"
```

PKCE の verifier（256bit の乱数。RFC 7636 では 128 文字まで）。認可リクエストでプロバイダーに渡すのは、その SHA-256 ハッシュだけ。

<h2 id="tocS_Jwk">Jwk</h2>
<!-- backwards compatibility -->
<a id="schemajwk"></a>
<a id="schema_Jwk"></a>
<a id="tocSjwk"></a>
<a id="tocsjwk"></a>

```json
{
  "kty": "OKP",
  "crv": "Ed25519",
  "x": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
  "kid": "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs",
  "use": "sig",
  "alg": "EdDSA"
}
```

署名を検証する公開鍵（RFC 8037 の OKP 鍵）。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|kty|string|true|none|鍵の種類|
|crv|string|true|none|曲線|
|x|string|true|none|公開鍵（base64url）|
|kid|string|true|none|鍵の ID。JWT のヘッダーの `kid` と照合する|
|use|string|true|none|用途（署名）|
|alg|string|true|none|署名アルゴリズム|

#### Enumerated Values

|Property|Value|
|---|---|
|kty|OKP|
|crv|Ed25519|
|use|sig|
|alg|EdDSA|

<h2 id="tocS_JwkList">JwkList</h2>
<!-- backwards compatibility -->
<a id="schemajwklist"></a>
<a id="schema_JwkList"></a>
<a id="tocSjwklist"></a>
<a id="tocsjwklist"></a>

```json
[
  {
    "kty": "OKP",
    "crv": "Ed25519",
    "x": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
    "kid": "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs",
    "use": "sig",
    "alg": "EdDSA"
  }
]
```

公開鍵の一覧。

<h2 id="tocS_Jwks">Jwks</h2>
<!-- backwards compatibility -->
<a id="schemajwks"></a>
<a id="schema_Jwks"></a>
<a id="tocSjwks"></a>
<a id="tocsjwks"></a>

```json
{
  "keys": [
    {
      "kty": "OKP",
      "crv": "Ed25519",
      "x": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
      "kid": "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs",
      "use": "sig",
      "alg": "EdDSA"
    }
  ]
}
```

公開鍵のセット（RFC 7517 の JWK Set）。鍵を入れ替えている間は、古い鍵と新しい鍵の両方を持つ。

### Properties

|Name|Type|Required|Restrictions|Description|
|---|---|---|---|---|
|keys|[JwkList](#schemajwklist)|true|none|公開鍵|
