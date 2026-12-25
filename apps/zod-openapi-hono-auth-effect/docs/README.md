# Schema docs

![ER diagram](er.svg)

<details>
<summary>The whole schema as SQL</summary>

```sql
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "user_detail" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_detail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_tmp" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "user_email" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_email_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_login_hashed_password" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "loginHashedPassword" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_login_hashed_password_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_login_github" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "githubId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_login_github_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_login_google" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "googleSub" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_login_google_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_active" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_active_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_leave" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_leave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_refresh_token_family" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userAgent" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_refresh_token_family_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_refresh_token" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "previousTokenId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_refresh_token_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "user_refresh_token_family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_password_reset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_password_reset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_totp_tmp" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "encryptedSecret" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_tmp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_totp" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "encryptedSecret" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_totp_use" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "counter" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_use_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_totp_failure" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_failure_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_totp_recovery_code" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_recovery_code_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_tmp_tokenHash_key" ON "user_tmp"("tokenHash");

CREATE INDEX "user_tmp_email_idx" ON "user_tmp"("email");

CREATE UNIQUE INDEX "user_email_email_key" ON "user_email"("email");

CREATE INDEX "user_email_userId_idx" ON "user_email"("userId");

CREATE UNIQUE INDEX "user_login_hashed_password_userId_key" ON "user_login_hashed_password"("userId");

CREATE UNIQUE INDEX "user_login_github_userId_key" ON "user_login_github"("userId");

CREATE UNIQUE INDEX "user_login_github_githubId_key" ON "user_login_github"("githubId");

CREATE UNIQUE INDEX "user_login_google_userId_key" ON "user_login_google"("userId");

CREATE UNIQUE INDEX "user_login_google_googleSub_key" ON "user_login_google"("googleSub");

CREATE INDEX "user_refresh_token_family_userId_idx" ON "user_refresh_token_family"("userId");

CREATE UNIQUE INDEX "user_refresh_token_previousTokenId_key" ON "user_refresh_token"("previousTokenId");

CREATE INDEX "user_refresh_token_familyId_idx" ON "user_refresh_token"("familyId");

CREATE UNIQUE INDEX "user_password_reset_tokenHash_key" ON "user_password_reset"("tokenHash");

CREATE INDEX "user_password_reset_userId_idx" ON "user_password_reset"("userId");

CREATE UNIQUE INDEX "user_totp_use_userId_counter_key" ON "user_totp_use"("userId", "counter");

CREATE INDEX "user_totp_failure_userId_idx" ON "user_totp_failure"("userId");

CREATE UNIQUE INDEX "user_totp_recovery_code_codeHash_key" ON "user_totp_recovery_code"("codeHash");

CREATE INDEX "user_totp_recovery_code_userId_idx" ON "user_totp_recovery_code"("userId");
```

</details>

## Contents

| Model                                                     | Table                        | Description                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [User](#model-User)                                       | `users`                      | ユーザー。すべてのユーザーが属する親テーブル。持つのは ID だけで、行は追加するだけ。更新は しない。属性・状態・ログイン方法は、それぞれの子テーブルに分ける。                                                                                                                                                                          |
| [UserDetail](#model-UserDetail)                           | `user_detail`                | ユーザーの属性。users に列を足したくなったら、ここに足す。有効なユーザーを読むときは、 user_active とここを JOIN する（どちらも主キーがユーザー ID なので、1 対 1）。                                                                                                                                                                  |
| [UserTmp](#model-UserTmp)                                 | `user_tmp`                   | 仮登録のユーザー。リンクをメールで送ったが、まだ登録を終えていないメールアドレス。状態は フラグではなく行で表す。登録を終えると users と user_active に移り、アドレスを確かめる前に users へ書くことはない。1 つのアドレスが複数の行を持てる（送ったメールごとに 1 行）。どの リンクも期限まで使え、期限の切れた行は日次の処理が消す。 |
| [UserEmail](#model-UserEmail)                             | `user_email`                 | ユーザーのメールアドレス。ログイン方法とは分けて持つ。                                                                                                                                                                                                                                                                                 |
| [UserLoginHashedPassword](#model-UserLoginHashedPassword) | `user_login_hashed_password` | パスワードログインの認証情報。ログイン方法ごとにテーブルを分ける。                                                                                                                                                                                                                                                                     |
| [UserLoginGithub](#model-UserLoginGithub)                 | `user_login_github`          | GitHub ログインの認証情報。ログイン方法ごとにテーブルを分ける。                                                                                                                                                                                                                                                                        |
| [UserLoginGoogle](#model-UserLoginGoogle)                 | `user_login_google`          | Google ログインの認証情報。ログイン方法ごとにテーブルを分ける。                                                                                                                                                                                                                                                                        |
| [UserActive](#model-UserActive)                           | `user_active`                | 有効なユーザー（退会していないユーザー）。状態はフラグではなく行で表す。ユーザーを読むときは ここから始めるので、退会したユーザーを除く条件を書き忘れることがない。                                                                                                                                                                    |
| [UserLeave](#model-UserLeave)                             | `user_leave`                 | 退会したユーザー。退会すると、行が user_active からここへ移る。日次の処理がここを見て、users の 行を消す。属性・認証情報などの子の行も、一緒に消える（ON DELETE CASCADE）。                                                                                                                                                            |
| [UserRefreshTokenFamily](#model-UserRefreshTokenFamily)   | `user_refresh_token_family`  | リフレッシュトークンの系列。ログインごとに 1 行で、ログアウトか再利用の検知で消す。期限の 切れた行は日次の処理が消す。持ち主に見せるログイン中の端末の 1 台でもある。                                                                                                                                                                  |
| [UserRefreshToken](#model-UserRefreshToken)               | `user_refresh_token`         | リフレッシュトークン。更新のたびに同じ系列の次の行を追加し（ローテーション）、置き換えた トークンより古い行を消す。系列には現在のトークンと 1 つ前のトークンが残る。行は更新しない。 トークンそのものは保存しない。トークンは JWT で、`jti` が行の ID であり、正しさは署名が 証明する。                                                |
| [UserPasswordReset](#model-UserPasswordReset)             | `user_password_reset`        | 頼まれて、まだ使われていないパスワードの再設定。リンクを使うと行を消すので、リンクが使えるのは 1 回だけ。期限の切れた行は日次の処理が消す。                                                                                                                                                                                            |
| [UserTotpTmp](#model-UserTotpTmp)                         | `user_totp_tmp`              | まだ確かめていない設定の TOTP の秘密。コードで確かめると user_totp へ移る。期限の切れた行は 日次の処理が消す。                                                                                                                                                                                                                         |
| [UserTotp](#model-UserTotp)                               | `user_totp`                  | 確かめ終えた TOTP の秘密。状態はフラグではなく行で表す。行がある間、2 段階認証は有効。                                                                                                                                                                                                                                                 |
| [UserTotpUse](#model-UserTotpUse)                         | `user_totp_use`              | 受け付けた TOTP のコード。時間ステップで持つ。コードが使えるのは 1 回だけ。同じ時間ステップは 2 回入れられず、それより前の時間ステップのコードは断る。コードを受け付けるたびに、20 ステップ （10 分）より前の行を消す。                                                                                                                |
| [UserTotpFailure](#model-UserTotpFailure)                 | `user_totp_failure`          | 2 段階目で間違えたコード。15 分のうちに 5 行たまると、いちばん古い行が 15 分たつまで、その ユーザーの 2 段階目をロックする。正しいコードが行を消す。                                                                                                                                                                                   |
| [UserTotpRecoveryCode](#model-UserTotpRecoveryCode)       | `user_totp_recovery_code`    | まだ使われていないリカバリーコード。認証アプリを失くしたユーザーがログインするためのもの。 コードを使うと行を消すので、コードが使えるのは 1 回だけ。                                                                                                                                                                                   |

## Models

<a id="model-User"></a>

### User

Table `users`. ユーザー。すべてのユーザーが属する親テーブル。持つのは ID だけで、行は追加するだけ。更新は
しない。属性・状態・ログイン方法は、それぞれの子テーブルに分ける。

![User and the models it relates to](tables/User.svg)

| Field       | Type       | Constraints | Default   | Description                             |
| ----------- | ---------- | ----------- | --------- | --------------------------------------- |
| `id`        | `String`   | PK NOT NULL | `cuid(2)` | ユーザー ID（サーバーが発行する cuid2） |
| `createdAt` | `DateTime` | NOT NULL    | `now()`   | 登録した日時                            |

#### Referenced by

- `id` ← [UserDetail.userId](#model-UserDetail) (one-to-one, on delete Cascade)
- `id` ← [UserEmail.userId](#model-UserEmail) (one-to-many, on delete Cascade)
- `id` ← [UserLoginHashedPassword.userId](#model-UserLoginHashedPassword) (one-to-one, on delete Cascade)
- `id` ← [UserLoginGithub.userId](#model-UserLoginGithub) (one-to-one, on delete Cascade)
- `id` ← [UserLoginGoogle.userId](#model-UserLoginGoogle) (one-to-one, on delete Cascade)
- `id` ← [UserActive.userId](#model-UserActive) (one-to-one, on delete Cascade)
- `id` ← [UserLeave.userId](#model-UserLeave) (one-to-one, on delete Cascade)
- `id` ← [UserRefreshTokenFamily.userId](#model-UserRefreshTokenFamily) (one-to-many, on delete Cascade)
- `id` ← [UserPasswordReset.userId](#model-UserPasswordReset) (one-to-many, on delete Cascade)
- `id` ← [UserTotpTmp.userId](#model-UserTotpTmp) (one-to-one, on delete Cascade)
- `id` ← [UserTotp.userId](#model-UserTotp) (one-to-one, on delete Cascade)
- `id` ← [UserTotpUse.userId](#model-UserTotpUse) (one-to-many, on delete Cascade)
- `id` ← [UserTotpFailure.userId](#model-UserTotpFailure) (one-to-many, on delete Cascade)
- `id` ← [UserTotpRecoveryCode.userId](#model-UserTotpRecoveryCode) (one-to-many, on delete Cascade)

#### Definition

```sql
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(users);
```

```sql
select
  "id",
  "createdAt"
from
  "users"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(users);
```

```sql
select
  count(*)
from
  "users"
```

**findMany**: Every row with its relations

```ts
await db.query.users.findMany({
  with: {
    detail: true,
    emails: true,
    loginHashedPassword: true,
    loginGithub: true,
    loginGoogle: true,
    active: true,
    leave: true,
    refreshTokenFamilies: true,
    passwordResets: true,
    totpTmp: true,
    totp: true,
    totpUses: true,
    totpFailures: true,
    totpRecoveryCodes: true,
  },
});
```

```sql
select
  "d0"."id" as "id",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object(
        'userId',
        "userId",
        'name',
        "name",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."userId" as "userId",
          "d1"."name" as "name",
          "d1"."createdAt" as "createdAt"
        from
          "user_detail" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "detail",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'userId',
          "userId",
          'email',
          "email",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."email" as "email",
          "d1"."createdAt" as "createdAt"
        from
          "user_email" as "d1"
        where
          "d0"."id" = "d1"."userId"
      ) as "t"
  ) as "emails",
  (
    select
      json_object(
        'id',
        "id",
        'userId',
        "userId",
        'loginHashedPassword',
        "loginHashedPassword",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."loginHashedPassword" as "loginHashedPassword",
          "d1"."createdAt" as "createdAt"
        from
          "user_login_hashed_password" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "loginHashedPassword",
  (
    select
      json_object(
        'id',
        "id",
        'userId',
        "userId",
        'githubId',
        "githubId",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."githubId" as "githubId",
          "d1"."createdAt" as "createdAt"
        from
          "user_login_github" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "loginGithub",
  (
    select
      json_object(
        'id',
        "id",
        'userId',
        "userId",
        'googleSub',
        "googleSub",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."googleSub" as "googleSub",
          "d1"."createdAt" as "createdAt"
        from
          "user_login_google" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "loginGoogle",
  (
    select
      json_object('userId', "userId", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."userId" as "userId",
          "d1"."createdAt" as "createdAt"
        from
          "user_active" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "active",
  (
    select
      json_object('userId', "userId", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."userId" as "userId",
          "d1"."createdAt" as "createdAt"
        from
          "user_leave" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "leave",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'userId',
          "userId",
          'userAgent',
          "userAgent",
          'expiresAt',
          "expiresAt",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."userAgent" as "userAgent",
          "d1"."expiresAt" as "expiresAt",
          "d1"."createdAt" as "createdAt"
        from
          "user_refresh_token_family" as "d1"
        where
          "d0"."id" = "d1"."userId"
      ) as "t"
  ) as "refreshTokenFamilies",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'userId',
          "userId",
          'tokenHash',
          "tokenHash",
          'expiresAt',
          "expiresAt",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."tokenHash" as "tokenHash",
          "d1"."expiresAt" as "expiresAt",
          "d1"."createdAt" as "createdAt"
        from
          "user_password_reset" as "d1"
        where
          "d0"."id" = "d1"."userId"
      ) as "t"
  ) as "passwordResets",
  (
    select
      json_object(
        'userId',
        "userId",
        'encryptedSecret',
        "encryptedSecret",
        'expiresAt',
        "expiresAt",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."userId" as "userId",
          "d1"."encryptedSecret" as "encryptedSecret",
          "d1"."expiresAt" as "expiresAt",
          "d1"."createdAt" as "createdAt"
        from
          "user_totp_tmp" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "totpTmp",
  (
    select
      json_object(
        'userId',
        "userId",
        'encryptedSecret',
        "encryptedSecret",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."userId" as "userId",
          "d1"."encryptedSecret" as "encryptedSecret",
          "d1"."createdAt" as "createdAt"
        from
          "user_totp" as "d1"
        where
          "d0"."id" = "d1"."userId"
        limit
          ?
      ) as "t"
  ) as "totp",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'userId',
          "userId",
          'counter',
          "counter",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."counter" as "counter",
          "d1"."createdAt" as "createdAt"
        from
          "user_totp_use" as "d1"
        where
          "d0"."id" = "d1"."userId"
      ) as "t"
  ) as "totpUses",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'userId',
          "userId",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."createdAt" as "createdAt"
        from
          "user_totp_failure" as "d1"
        where
          "d0"."id" = "d1"."userId"
      ) as "t"
  ) as "totpFailures",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'userId',
          "userId",
          'codeHash',
          "codeHash",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."codeHash" as "codeHash",
          "d1"."createdAt" as "createdAt"
        from
          "user_totp_recovery_code" as "d1"
        where
          "d0"."id" = "d1"."userId"
      ) as "t"
  ) as "totpRecoveryCodes"
from
  "users" as "d0"
-- params: [1,1,1,1,1,1,1,1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.users.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."createdAt" as "createdAt"
from
  "users" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(users).values({});
```

```sql
insert into
  "users" ("id", "createdAt")
values
  (?, ?)
-- params: ["<cuid(2)>","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(users)
  .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
  .where(eq(users.id, "example"));
```

```sql
update "users"
set
  "createdAt" = ?
where
  "users"."id" = ?
-- params: ["2026-01-01T00:00:00.000+00:00","example"]
```

**delete**: Delete a row

```ts
await db.delete(users).where(eq(users.id, "example"));
```

```sql
delete from "users"
where
  "users"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserDetail"></a>

### UserDetail

Table `user_detail`. ユーザーの属性。users に列を足したくなったら、ここに足す。有効なユーザーを読むときは、
user_active とここを JOIN する（どちらも主キーがユーザー ID なので、1 対 1）。

![UserDetail and the models it relates to](tables/UserDetail.svg)

| Field       | Type       | Constraints                          | Default | Description        |
| ----------- | ---------- | ------------------------------------ | ------- | ------------------ |
| `userId`    | `String`   | PK NOT NULL → [User.id](#model-User) |         | ユーザー ID        |
| `name`      | `String`   | NOT NULL                             |         | 表示名             |
| `createdAt` | `DateTime` | NOT NULL                             | `now()` | 属性を登録した日時 |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_detail" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_detail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userDetail);
```

```sql
select
  "userId",
  "name",
  "createdAt"
from
  "user_detail"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userDetail);
```

```sql
select
  count(*)
from
  "user_detail"
```

**findMany**: Every row with its relations

```ts
await db.query.userDetail.findMany({ with: { user: true } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."name" as "name",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_detail" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userDetail.findFirst({ where: { userId: "example" } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."name" as "name",
  "d0"."createdAt" as "createdAt"
from
  "user_detail" as "d0"
where
  "d0"."userId" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userDetail).values({ userId: "example", name: "example" });
```

```sql
insert into
  "user_detail" ("userId", "name", "createdAt")
values
  (?, ?, ?)
-- params: ["example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db.update(userDetail).set({ name: "example" }).where(eq(userDetail.userId, "example"));
```

```sql
update "user_detail"
set
  "name" = ?
where
  "user_detail"."userId" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userDetail).where(eq(userDetail.userId, "example"));
```

```sql
delete from "user_detail"
where
  "user_detail"."userId" = ?
-- params: ["example"]
```

</details>

<a id="model-UserTmp"></a>

### UserTmp

Table `user_tmp`. 仮登録のユーザー。リンクをメールで送ったが、まだ登録を終えていないメールアドレス。状態は
フラグではなく行で表す。登録を終えると users と user_active に移り、アドレスを確かめる前に
users へ書くことはない。1 つのアドレスが複数の行を持てる（送ったメールごとに 1 行）。どの
リンクも期限まで使え、期限の切れた行は日次の処理が消す。

| Field       | Type       | Constraints     | Default   | Description                                                                                 |
| ----------- | ---------- | --------------- | --------- | ------------------------------------------------------------------------------------------- |
| `id`        | `String`   | PK NOT NULL     | `cuid(2)` | 仮登録 ID（サーバーが発行する cuid2）                                                       |
| `email`     | `String`   | NOT NULL        |           | 確かめるメールアドレス（小文字で保存する）                                                  |
| `tokenHash` | `String`   | UNIQUE NOT NULL |           | メールのリンクに入れたトークンの SHA-256 ハッシュ。トークンそのものはメールの中にしか無い。 |
| `expiresAt` | `DateTime` | NOT NULL        |           | リンクの有効期限                                                                            |
| `createdAt` | `DateTime` | NOT NULL        | `now()`   | メールを頼まれた日時                                                                        |

#### Indexes

- `@@index([email])`

#### Definition

```sql
CREATE TABLE "user_tmp" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "user_tmp_tokenHash_key" ON "user_tmp"("tokenHash");

CREATE INDEX "user_tmp_email_idx" ON "user_tmp"("email");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userTmp);
```

```sql
select
  "id",
  "email",
  "tokenHash",
  "expiresAt",
  "createdAt"
from
  "user_tmp"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userTmp);
```

```sql
select
  count(*)
from
  "user_tmp"
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userTmp.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."email" as "email",
  "d0"."tokenHash" as "tokenHash",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt"
from
  "user_tmp" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db
  .insert(userTmp)
  .values({
    email: "example",
    tokenHash: "example",
    expiresAt: new Date("2026-01-01T00:00:00.000Z"),
  });
```

```sql
insert into
  "user_tmp" (
    "id",
    "email",
    "tokenHash",
    "expiresAt",
    "createdAt"
  )
values
  (?, ?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db.update(userTmp).set({ email: "example" }).where(eq(userTmp.id, "example"));
```

```sql
update "user_tmp"
set
  "email" = ?
where
  "user_tmp"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userTmp).where(eq(userTmp.id, "example"));
```

```sql
delete from "user_tmp"
where
  "user_tmp"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserEmail"></a>

### UserEmail

Table `user_email`. ユーザーのメールアドレス。ログイン方法とは分けて持つ。

![UserEmail and the models it relates to](tables/UserEmail.svg)

| Field       | Type       | Constraints                       | Default   | Description                                   |
| ----------- | ---------- | --------------------------------- | --------- | --------------------------------------------- |
| `id`        | `String`   | PK NOT NULL                       | `cuid(2)` | メールアドレス ID（サーバーが発行する cuid2） |
| `userId`    | `String`   | NOT NULL → [User.id](#model-User) |           | ユーザー ID                                   |
| `email`     | `String`   | UNIQUE NOT NULL                   |           | メールアドレス（小文字で保存する）            |
| `createdAt` | `DateTime` | NOT NULL                          | `now()`   | メールアドレスを登録した日時                  |

#### Indexes

- `@@index([userId])`

#### References

- `userId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_email" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_email_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_email_email_key" ON "user_email"("email");

CREATE INDEX "user_email_userId_idx" ON "user_email"("userId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userEmail);
```

```sql
select
  "id",
  "userId",
  "email",
  "createdAt"
from
  "user_email"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userEmail);
```

```sql
select
  count(*)
from
  "user_email"
```

**findMany**: Every row with its relations

```ts
await db.query.userEmail.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."email" as "email",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_email" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userEmail.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."email" as "email",
  "d0"."createdAt" as "createdAt"
from
  "user_email" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userEmail).values({ userId: "example", email: "example" });
```

```sql
insert into
  "user_email" ("id", "userId", "email", "createdAt")
values
  (?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db.update(userEmail).set({ email: "example" }).where(eq(userEmail.id, "example"));
```

```sql
update "user_email"
set
  "email" = ?
where
  "user_email"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userEmail).where(eq(userEmail.id, "example"));
```

```sql
delete from "user_email"
where
  "user_email"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserLoginHashedPassword"></a>

### UserLoginHashedPassword

Table `user_login_hashed_password`. パスワードログインの認証情報。ログイン方法ごとにテーブルを分ける。

![UserLoginHashedPassword and the models it relates to](tables/UserLoginHashedPassword.svg)

| Field                 | Type       | Constraints                              | Default   | Description                                                    |
| --------------------- | ---------- | ---------------------------------------- | --------- | -------------------------------------------------------------- |
| `id`                  | `String`   | PK NOT NULL                              | `cuid(2)` | 認証情報 ID（サーバーが発行する cuid2）                        |
| `userId`              | `String`   | UNIQUE NOT NULL → [User.id](#model-User) |           | ユーザー ID（ユーザーごとに 1 行）                             |
| `loginHashedPassword` | `String`   | NOT NULL                                 |           | ハッシュ化したパスワード（アルゴリズム・コスト・ソルトを含む） |
| `createdAt`           | `DateTime` | NOT NULL                                 | `now()`   | 認証情報を登録した日時                                         |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_login_hashed_password" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "loginHashedPassword" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_login_hashed_password_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_login_hashed_password_userId_key" ON "user_login_hashed_password"("userId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userLoginHashedPassword);
```

```sql
select
  "id",
  "userId",
  "loginHashedPassword",
  "createdAt"
from
  "user_login_hashed_password"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userLoginHashedPassword);
```

```sql
select
  count(*)
from
  "user_login_hashed_password"
```

**findMany**: Every row with its relations

```ts
await db.query.userLoginHashedPassword.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."loginHashedPassword" as "loginHashedPassword",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_login_hashed_password" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userLoginHashedPassword.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."loginHashedPassword" as "loginHashedPassword",
  "d0"."createdAt" as "createdAt"
from
  "user_login_hashed_password" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db
  .insert(userLoginHashedPassword)
  .values({ userId: "example", loginHashedPassword: "example" });
```

```sql
insert into
  "user_login_hashed_password" (
    "id",
    "userId",
    "loginHashedPassword",
    "createdAt"
  )
values
  (?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userLoginHashedPassword)
  .set({ loginHashedPassword: "example" })
  .where(eq(userLoginHashedPassword.id, "example"));
```

```sql
update "user_login_hashed_password"
set
  "loginHashedPassword" = ?
where
  "user_login_hashed_password"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userLoginHashedPassword).where(eq(userLoginHashedPassword.id, "example"));
```

```sql
delete from "user_login_hashed_password"
where
  "user_login_hashed_password"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserLoginGithub"></a>

### UserLoginGithub

Table `user_login_github`. GitHub ログインの認証情報。ログイン方法ごとにテーブルを分ける。

![UserLoginGithub and the models it relates to](tables/UserLoginGithub.svg)

| Field       | Type       | Constraints                              | Default   | Description                                                |
| ----------- | ---------- | ---------------------------------------- | --------- | ---------------------------------------------------------- |
| `id`        | `String`   | PK NOT NULL                              | `cuid(2)` | 認証情報 ID（サーバーが発行する cuid2）                    |
| `userId`    | `String`   | UNIQUE NOT NULL → [User.id](#model-User) |           | ユーザー ID（ユーザーごとに 1 行）                         |
| `githubId`  | `String`   | UNIQUE NOT NULL                          |           | GitHub のユーザー ID（変わることのない数値。文字列で持つ） |
| `createdAt` | `DateTime` | NOT NULL                                 | `now()`   | 認証情報を登録した日時                                     |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_login_github" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "githubId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_login_github_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_login_github_userId_key" ON "user_login_github"("userId");

CREATE UNIQUE INDEX "user_login_github_githubId_key" ON "user_login_github"("githubId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userLoginGithub);
```

```sql
select
  "id",
  "userId",
  "githubId",
  "createdAt"
from
  "user_login_github"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userLoginGithub);
```

```sql
select
  count(*)
from
  "user_login_github"
```

**findMany**: Every row with its relations

```ts
await db.query.userLoginGithub.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."githubId" as "githubId",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_login_github" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userLoginGithub.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."githubId" as "githubId",
  "d0"."createdAt" as "createdAt"
from
  "user_login_github" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userLoginGithub).values({ userId: "example", githubId: "example" });
```

```sql
insert into
  "user_login_github" ("id", "userId", "githubId", "createdAt")
values
  (?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userLoginGithub)
  .set({ githubId: "example" })
  .where(eq(userLoginGithub.id, "example"));
```

```sql
update "user_login_github"
set
  "githubId" = ?
where
  "user_login_github"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userLoginGithub).where(eq(userLoginGithub.id, "example"));
```

```sql
delete from "user_login_github"
where
  "user_login_github"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserLoginGoogle"></a>

### UserLoginGoogle

Table `user_login_google`. Google ログインの認証情報。ログイン方法ごとにテーブルを分ける。

![UserLoginGoogle and the models it relates to](tables/UserLoginGoogle.svg)

| Field       | Type       | Constraints                              | Default   | Description                                                         |
| ----------- | ---------- | ---------------------------------------- | --------- | ------------------------------------------------------------------- |
| `id`        | `String`   | PK NOT NULL                              | `cuid(2)` | 認証情報 ID（サーバーが発行する cuid2）                             |
| `userId`    | `String`   | UNIQUE NOT NULL → [User.id](#model-User) |           | ユーザー ID（ユーザーごとに 1 行）                                  |
| `googleSub` | `String`   | UNIQUE NOT NULL                          |           | Google のアカウント ID（OpenID Connect の `sub`。変わることがない） |
| `createdAt` | `DateTime` | NOT NULL                                 | `now()`   | 認証情報を登録した日時                                              |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_login_google" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "googleSub" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_login_google_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_login_google_userId_key" ON "user_login_google"("userId");

CREATE UNIQUE INDEX "user_login_google_googleSub_key" ON "user_login_google"("googleSub");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userLoginGoogle);
```

```sql
select
  "id",
  "userId",
  "googleSub",
  "createdAt"
from
  "user_login_google"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userLoginGoogle);
```

```sql
select
  count(*)
from
  "user_login_google"
```

**findMany**: Every row with its relations

```ts
await db.query.userLoginGoogle.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."googleSub" as "googleSub",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_login_google" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userLoginGoogle.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."googleSub" as "googleSub",
  "d0"."createdAt" as "createdAt"
from
  "user_login_google" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userLoginGoogle).values({ userId: "example", googleSub: "example" });
```

```sql
insert into
  "user_login_google" ("id", "userId", "googleSub", "createdAt")
values
  (?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userLoginGoogle)
  .set({ googleSub: "example" })
  .where(eq(userLoginGoogle.id, "example"));
```

```sql
update "user_login_google"
set
  "googleSub" = ?
where
  "user_login_google"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userLoginGoogle).where(eq(userLoginGoogle.id, "example"));
```

```sql
delete from "user_login_google"
where
  "user_login_google"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserActive"></a>

### UserActive

Table `user_active`. 有効なユーザー（退会していないユーザー）。状態はフラグではなく行で表す。ユーザーを読むときは
ここから始めるので、退会したユーザーを除く条件を書き忘れることがない。

![UserActive and the models it relates to](tables/UserActive.svg)

| Field       | Type       | Constraints                          | Default | Description      |
| ----------- | ---------- | ------------------------------------ | ------- | ---------------- |
| `userId`    | `String`   | PK NOT NULL → [User.id](#model-User) |         | ユーザー ID      |
| `createdAt` | `DateTime` | NOT NULL                             | `now()` | 有効になった日時 |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_active" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_active_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userActive);
```

```sql
select
  "userId",
  "createdAt"
from
  "user_active"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userActive);
```

```sql
select
  count(*)
from
  "user_active"
```

**findMany**: Every row with its relations

```ts
await db.query.userActive.findMany({ with: { user: true } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_active" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userActive.findFirst({ where: { userId: "example" } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."createdAt" as "createdAt"
from
  "user_active" as "d0"
where
  "d0"."userId" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userActive).values({ userId: "example" });
```

```sql
insert into
  "user_active" ("userId", "createdAt")
values
  (?, ?)
-- params: ["example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userActive)
  .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
  .where(eq(userActive.userId, "example"));
```

```sql
update "user_active"
set
  "createdAt" = ?
where
  "user_active"."userId" = ?
-- params: ["2026-01-01T00:00:00.000+00:00","example"]
```

**delete**: Delete a row

```ts
await db.delete(userActive).where(eq(userActive.userId, "example"));
```

```sql
delete from "user_active"
where
  "user_active"."userId" = ?
-- params: ["example"]
```

</details>

<a id="model-UserLeave"></a>

### UserLeave

Table `user_leave`. 退会したユーザー。退会すると、行が user_active からここへ移る。日次の処理がここを見て、users の
行を消す。属性・認証情報などの子の行も、一緒に消える（ON DELETE CASCADE）。

![UserLeave and the models it relates to](tables/UserLeave.svg)

| Field       | Type       | Constraints                          | Default | Description  |
| ----------- | ---------- | ------------------------------------ | ------- | ------------ |
| `userId`    | `String`   | PK NOT NULL → [User.id](#model-User) |         | ユーザー ID  |
| `createdAt` | `DateTime` | NOT NULL                             | `now()` | 退会した日時 |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_leave" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_leave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userLeave);
```

```sql
select
  "userId",
  "createdAt"
from
  "user_leave"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userLeave);
```

```sql
select
  count(*)
from
  "user_leave"
```

**findMany**: Every row with its relations

```ts
await db.query.userLeave.findMany({ with: { user: true } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_leave" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userLeave.findFirst({ where: { userId: "example" } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."createdAt" as "createdAt"
from
  "user_leave" as "d0"
where
  "d0"."userId" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userLeave).values({ userId: "example" });
```

```sql
insert into
  "user_leave" ("userId", "createdAt")
values
  (?, ?)
-- params: ["example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userLeave)
  .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
  .where(eq(userLeave.userId, "example"));
```

```sql
update "user_leave"
set
  "createdAt" = ?
where
  "user_leave"."userId" = ?
-- params: ["2026-01-01T00:00:00.000+00:00","example"]
```

**delete**: Delete a row

```ts
await db.delete(userLeave).where(eq(userLeave.userId, "example"));
```

```sql
delete from "user_leave"
where
  "user_leave"."userId" = ?
-- params: ["example"]
```

</details>

<a id="model-UserRefreshTokenFamily"></a>

### UserRefreshTokenFamily

Table `user_refresh_token_family`. リフレッシュトークンの系列。ログインごとに 1 行で、ログアウトか再利用の検知で消す。期限の
切れた行は日次の処理が消す。持ち主に見せるログイン中の端末の 1 台でもある。

![UserRefreshTokenFamily and the models it relates to](tables/UserRefreshTokenFamily.svg)

| Field       | Type       | Constraints                       | Default   | Description                                                                                                  |
| ----------- | ---------- | --------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------ |
| `id`        | `String`   | PK NOT NULL                       | `cuid(2)` | 系列 ID（サーバーが発行する cuid2）。アクセストークンとリフレッシュトークン（JWT）の `sid`。                 |
| `userId`    | `String`   | NOT NULL → [User.id](#model-User) |           | ユーザー ID                                                                                                  |
| `userAgent` | `String`   | NULL                              |           | ログインしたときの User-Agent（先頭の 512 文字）。持ち主が端末を見分けるために使う。 送ってこなければ null。 |
| `expiresAt` | `DateTime` | NOT NULL                          |           | 系列の有効期限（ログインから数えた絶対的な期限。ローテーションでは延びない）                                 |
| `createdAt` | `DateTime` | NOT NULL                          | `now()`   | ログインした日時                                                                                             |

#### Indexes

- `@@index([userId])`

#### References

- `userId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Referenced by

- `id` ← [UserRefreshToken.familyId](#model-UserRefreshToken) (one-to-many, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_refresh_token_family" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userAgent" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_refresh_token_family_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "user_refresh_token_family_userId_idx" ON "user_refresh_token_family"("userId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userRefreshTokenFamily);
```

```sql
select
  "id",
  "userId",
  "userAgent",
  "expiresAt",
  "createdAt"
from
  "user_refresh_token_family"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userRefreshTokenFamily);
```

```sql
select
  count(*)
from
  "user_refresh_token_family"
```

**findMany**: Every row with its relations

```ts
await db.query.userRefreshTokenFamily.findMany({ with: { user: true, tokens: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."userAgent" as "userAgent",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user",
  (
    select
      json_group_array(
        json_object(
          'id',
          "id",
          'familyId',
          "familyId",
          'previousTokenId',
          "previousTokenId",
          'expiresAt',
          "expiresAt",
          'createdAt',
          "createdAt"
        )
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."familyId" as "familyId",
          "d1"."previousTokenId" as "previousTokenId",
          "d1"."expiresAt" as "expiresAt",
          "d1"."createdAt" as "createdAt"
        from
          "user_refresh_token" as "d1"
        where
          "d0"."id" = "d1"."familyId"
      ) as "t"
  ) as "tokens"
from
  "user_refresh_token_family" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userRefreshTokenFamily.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."userAgent" as "userAgent",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt"
from
  "user_refresh_token_family" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db
  .insert(userRefreshTokenFamily)
  .values({ userId: "example", expiresAt: new Date("2026-01-01T00:00:00.000Z") });
```

```sql
insert into
  "user_refresh_token_family" (
    "id",
    "userId",
    "userAgent",
    "expiresAt",
    "createdAt"
  )
values
  (?, ?, null, ?, ?)
-- params: ["<cuid(2)>","example","2026-01-01T00:00:00.000+00:00","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userRefreshTokenFamily)
  .set({ userAgent: "example" })
  .where(eq(userRefreshTokenFamily.id, "example"));
```

```sql
update "user_refresh_token_family"
set
  "userAgent" = ?
where
  "user_refresh_token_family"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userRefreshTokenFamily).where(eq(userRefreshTokenFamily.id, "example"));
```

```sql
delete from "user_refresh_token_family"
where
  "user_refresh_token_family"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserRefreshToken"></a>

### UserRefreshToken

Table `user_refresh_token`. リフレッシュトークン。更新のたびに同じ系列の次の行を追加し（ローテーション）、置き換えた
トークンより古い行を消す。系列には現在のトークンと 1 つ前のトークンが残る。行は更新しない。
トークンそのものは保存しない。トークンは JWT で、`jti` が行の ID であり、正しさは署名が
証明する。

![UserRefreshToken and the models it relates to](tables/UserRefreshToken.svg)

| Field             | Type       | Constraints                                                           | Default   | Description                                                                                                                                                                                                                                                                                                          |
| ----------------- | ---------- | --------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | `String`   | PK NOT NULL                                                           | `cuid(2)` | トークン ID（サーバーが発行する cuid2）。リフレッシュトークン（JWT）の `jti`。                                                                                                                                                                                                                                       |
| `familyId`        | `String`   | NOT NULL → [UserRefreshTokenFamily.id](#model-UserRefreshTokenFamily) |           | 系列 ID                                                                                                                                                                                                                                                                                                              |
| `previousTokenId` | `String`   | UNIQUE NULL                                                           |           | このトークンが置き換えたトークンの ID（ログインの最初のトークンは null）。自分を指す行が あるトークンは使用済み。一意なので、1 つのトークンは 1 回しか置き換えられない。同時に届いた 2 つの更新は、片方が次のトークンを追加し、もう片方は同じトークンを受け取る。指す先の行が 後で消されるので、外部キーにはしない。 |
| `expiresAt`       | `DateTime` | NOT NULL                                                              |           | トークンの有効期限（使われないまま置かれた場合）                                                                                                                                                                                                                                                                     |
| `createdAt`       | `DateTime` | NOT NULL                                                              | `now()`   | トークンを発行した日時（置き換えたトークンが使われた日時）                                                                                                                                                                                                                                                           |

#### Indexes

- `@@index([familyId])`

#### References

- `familyId` → [UserRefreshTokenFamily.id](#model-UserRefreshTokenFamily) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_refresh_token" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "previousTokenId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_refresh_token_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "user_refresh_token_family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_refresh_token_previousTokenId_key" ON "user_refresh_token"("previousTokenId");

CREATE INDEX "user_refresh_token_familyId_idx" ON "user_refresh_token"("familyId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userRefreshToken);
```

```sql
select
  "id",
  "familyId",
  "previousTokenId",
  "expiresAt",
  "createdAt"
from
  "user_refresh_token"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userRefreshToken);
```

```sql
select
  count(*)
from
  "user_refresh_token"
```

**findMany**: Every row with its relations

```ts
await db.query.userRefreshToken.findMany({ with: { family: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."familyId" as "familyId",
  "d0"."previousTokenId" as "previousTokenId",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object(
        'id',
        "id",
        'userId',
        "userId",
        'userAgent',
        "userAgent",
        'expiresAt',
        "expiresAt",
        'createdAt',
        "createdAt"
      ) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."userId" as "userId",
          "d1"."userAgent" as "userAgent",
          "d1"."expiresAt" as "expiresAt",
          "d1"."createdAt" as "createdAt"
        from
          "user_refresh_token_family" as "d1"
        where
          "d0"."familyId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "family"
from
  "user_refresh_token" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userRefreshToken.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."familyId" as "familyId",
  "d0"."previousTokenId" as "previousTokenId",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt"
from
  "user_refresh_token" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db
  .insert(userRefreshToken)
  .values({ familyId: "example", expiresAt: new Date("2026-01-01T00:00:00.000Z") });
```

```sql
insert into
  "user_refresh_token" (
    "id",
    "familyId",
    "previousTokenId",
    "expiresAt",
    "createdAt"
  )
values
  (?, ?, null, ?, ?)
-- params: ["<cuid(2)>","example","2026-01-01T00:00:00.000+00:00","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userRefreshToken)
  .set({ previousTokenId: "example" })
  .where(eq(userRefreshToken.id, "example"));
```

```sql
update "user_refresh_token"
set
  "previousTokenId" = ?
where
  "user_refresh_token"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userRefreshToken).where(eq(userRefreshToken.id, "example"));
```

```sql
delete from "user_refresh_token"
where
  "user_refresh_token"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserPasswordReset"></a>

### UserPasswordReset

Table `user_password_reset`. 頼まれて、まだ使われていないパスワードの再設定。リンクを使うと行を消すので、リンクが使えるのは
1 回だけ。期限の切れた行は日次の処理が消す。

![UserPasswordReset and the models it relates to](tables/UserPasswordReset.svg)

| Field       | Type       | Constraints                       | Default   | Description                                                                                 |
| ----------- | ---------- | --------------------------------- | --------- | ------------------------------------------------------------------------------------------- |
| `id`        | `String`   | PK NOT NULL                       | `cuid(2)` | 再設定 ID（サーバーが発行する cuid2）                                                       |
| `userId`    | `String`   | NOT NULL → [User.id](#model-User) |           | ユーザー ID                                                                                 |
| `tokenHash` | `String`   | UNIQUE NOT NULL                   |           | メールのリンクに入れたトークンの SHA-256 ハッシュ。トークンそのものはメールの中にしか無い。 |
| `expiresAt` | `DateTime` | NOT NULL                          |           | リンクの有効期限                                                                            |
| `createdAt` | `DateTime` | NOT NULL                          | `now()`   | 再設定を頼まれた日時                                                                        |

#### Indexes

- `@@index([userId])`

#### References

- `userId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_password_reset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_password_reset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_password_reset_tokenHash_key" ON "user_password_reset"("tokenHash");

CREATE INDEX "user_password_reset_userId_idx" ON "user_password_reset"("userId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userPasswordReset);
```

```sql
select
  "id",
  "userId",
  "tokenHash",
  "expiresAt",
  "createdAt"
from
  "user_password_reset"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userPasswordReset);
```

```sql
select
  count(*)
from
  "user_password_reset"
```

**findMany**: Every row with its relations

```ts
await db.query.userPasswordReset.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."tokenHash" as "tokenHash",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_password_reset" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userPasswordReset.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."tokenHash" as "tokenHash",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt"
from
  "user_password_reset" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db
  .insert(userPasswordReset)
  .values({
    userId: "example",
    tokenHash: "example",
    expiresAt: new Date("2026-01-01T00:00:00.000Z"),
  });
```

```sql
insert into
  "user_password_reset" (
    "id",
    "userId",
    "tokenHash",
    "expiresAt",
    "createdAt"
  )
values
  (?, ?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userPasswordReset)
  .set({ tokenHash: "example" })
  .where(eq(userPasswordReset.id, "example"));
```

```sql
update "user_password_reset"
set
  "tokenHash" = ?
where
  "user_password_reset"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userPasswordReset).where(eq(userPasswordReset.id, "example"));
```

```sql
delete from "user_password_reset"
where
  "user_password_reset"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserTotpTmp"></a>

### UserTotpTmp

Table `user_totp_tmp`. まだ確かめていない設定の TOTP の秘密。コードで確かめると user_totp へ移る。期限の切れた行は
日次の処理が消す。

![UserTotpTmp and the models it relates to](tables/UserTotpTmp.svg)

| Field             | Type       | Constraints                          | Default | Description                                          |
| ----------------- | ---------- | ------------------------------------ | ------- | ---------------------------------------------------- |
| `userId`          | `String`   | PK NOT NULL → [User.id](#model-User) |         | ユーザー ID（ユーザーごとに設定は 1 つ）             |
| `encryptedSecret` | `String`   | NOT NULL                             |         | 暗号化した TOTP の秘密（`sub` がユーザー ID の JWE） |
| `expiresAt`       | `DateTime` | NOT NULL                             |         | 設定の有効期限                                       |
| `createdAt`       | `DateTime` | NOT NULL                             | `now()` | 設定を始めた日時                                     |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_totp_tmp" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "encryptedSecret" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_tmp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userTotpTmp);
```

```sql
select
  "userId",
  "encryptedSecret",
  "expiresAt",
  "createdAt"
from
  "user_totp_tmp"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userTotpTmp);
```

```sql
select
  count(*)
from
  "user_totp_tmp"
```

**findMany**: Every row with its relations

```ts
await db.query.userTotpTmp.findMany({ with: { user: true } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."encryptedSecret" as "encryptedSecret",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_totp_tmp" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userTotpTmp.findFirst({ where: { userId: "example" } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."encryptedSecret" as "encryptedSecret",
  "d0"."expiresAt" as "expiresAt",
  "d0"."createdAt" as "createdAt"
from
  "user_totp_tmp" as "d0"
where
  "d0"."userId" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db
  .insert(userTotpTmp)
  .values({
    userId: "example",
    encryptedSecret: "example",
    expiresAt: new Date("2026-01-01T00:00:00.000Z"),
  });
```

```sql
insert into
  "user_totp_tmp" (
    "userId",
    "encryptedSecret",
    "expiresAt",
    "createdAt"
  )
values
  (?, ?, ?, ?)
-- params: ["example","example","2026-01-01T00:00:00.000+00:00","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userTotpTmp)
  .set({ encryptedSecret: "example" })
  .where(eq(userTotpTmp.userId, "example"));
```

```sql
update "user_totp_tmp"
set
  "encryptedSecret" = ?
where
  "user_totp_tmp"."userId" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userTotpTmp).where(eq(userTotpTmp.userId, "example"));
```

```sql
delete from "user_totp_tmp"
where
  "user_totp_tmp"."userId" = ?
-- params: ["example"]
```

</details>

<a id="model-UserTotp"></a>

### UserTotp

Table `user_totp`. 確かめ終えた TOTP の秘密。状態はフラグではなく行で表す。行がある間、2 段階認証は有効。

![UserTotp and the models it relates to](tables/UserTotp.svg)

| Field             | Type       | Constraints                          | Default | Description                                          |
| ----------------- | ---------- | ------------------------------------ | ------- | ---------------------------------------------------- |
| `userId`          | `String`   | PK NOT NULL → [User.id](#model-User) |         | ユーザー ID                                          |
| `encryptedSecret` | `String`   | NOT NULL                             |         | 暗号化した TOTP の秘密（`sub` がユーザー ID の JWE） |
| `createdAt`       | `DateTime` | NOT NULL                             | `now()` | 2 段階認証を有効にした日時                           |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_totp" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "encryptedSecret" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userTotp);
```

```sql
select
  "userId",
  "encryptedSecret",
  "createdAt"
from
  "user_totp"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userTotp);
```

```sql
select
  count(*)
from
  "user_totp"
```

**findMany**: Every row with its relations

```ts
await db.query.userTotp.findMany({ with: { user: true } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."encryptedSecret" as "encryptedSecret",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_totp" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userTotp.findFirst({ where: { userId: "example" } });
```

```sql
select
  "d0"."userId" as "userId",
  "d0"."encryptedSecret" as "encryptedSecret",
  "d0"."createdAt" as "createdAt"
from
  "user_totp" as "d0"
where
  "d0"."userId" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userTotp).values({ userId: "example", encryptedSecret: "example" });
```

```sql
insert into
  "user_totp" ("userId", "encryptedSecret", "createdAt")
values
  (?, ?, ?)
-- params: ["example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db.update(userTotp).set({ encryptedSecret: "example" }).where(eq(userTotp.userId, "example"));
```

```sql
update "user_totp"
set
  "encryptedSecret" = ?
where
  "user_totp"."userId" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userTotp).where(eq(userTotp.userId, "example"));
```

```sql
delete from "user_totp"
where
  "user_totp"."userId" = ?
-- params: ["example"]
```

</details>

<a id="model-UserTotpUse"></a>

### UserTotpUse

Table `user_totp_use`. 受け付けた TOTP のコード。時間ステップで持つ。コードが使えるのは 1 回だけ。同じ時間ステップは
2 回入れられず、それより前の時間ステップのコードは断る。コードを受け付けるたびに、20 ステップ
（10 分）より前の行を消す。

![UserTotpUse and the models it relates to](tables/UserTotpUse.svg)

| Field       | Type       | Constraints                       | Default   | Description                                                     |
| ----------- | ---------- | --------------------------------- | --------- | --------------------------------------------------------------- |
| `id`        | `String`   | PK NOT NULL                       | `cuid(2)` | 使用 ID（サーバーが発行する cuid2）                             |
| `userId`    | `String`   | NOT NULL → [User.id](#model-User) |           | ユーザー ID                                                     |
| `counter`   | `Int`      | NOT NULL                          |           | 受け付けたコードの時間ステップ（Unix 時間を 30 秒で割ったもの） |
| `createdAt` | `DateTime` | NOT NULL                          | `now()`   | コードを受け付けた日時                                          |

#### Indexes

- `@@unique([userId, counter])`

#### References

- `userId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_totp_use" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "counter" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_use_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_totp_use_userId_counter_key" ON "user_totp_use"("userId", "counter");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userTotpUse);
```

```sql
select
  "id",
  "userId",
  "counter",
  "createdAt"
from
  "user_totp_use"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userTotpUse);
```

```sql
select
  count(*)
from
  "user_totp_use"
```

**findMany**: Every row with its relations

```ts
await db.query.userTotpUse.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."counter" as "counter",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_totp_use" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userTotpUse.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."counter" as "counter",
  "d0"."createdAt" as "createdAt"
from
  "user_totp_use" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userTotpUse).values({ userId: "example", counter: 1 });
```

```sql
insert into
  "user_totp_use" ("id", "userId", "counter", "createdAt")
values
  (?, ?, ?, ?)
-- params: ["<cuid(2)>","example",1,"2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db.update(userTotpUse).set({ counter: 1 }).where(eq(userTotpUse.id, "example"));
```

```sql
update "user_totp_use"
set
  "counter" = ?
where
  "user_totp_use"."id" = ?
-- params: [1,"example"]
```

**delete**: Delete a row

```ts
await db.delete(userTotpUse).where(eq(userTotpUse.id, "example"));
```

```sql
delete from "user_totp_use"
where
  "user_totp_use"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserTotpFailure"></a>

### UserTotpFailure

Table `user_totp_failure`. 2 段階目で間違えたコード。15 分のうちに 5 行たまると、いちばん古い行が 15 分たつまで、その
ユーザーの 2 段階目をロックする。正しいコードが行を消す。

![UserTotpFailure and the models it relates to](tables/UserTotpFailure.svg)

| Field       | Type       | Constraints                       | Default   | Description                         |
| ----------- | ---------- | --------------------------------- | --------- | ----------------------------------- |
| `id`        | `String`   | PK NOT NULL                       | `cuid(2)` | 失敗 ID（サーバーが発行する cuid2） |
| `userId`    | `String`   | NOT NULL → [User.id](#model-User) |           | ユーザー ID                         |
| `createdAt` | `DateTime` | NOT NULL                          | `now()`   | 間違ったコードが入力された日時      |

#### Indexes

- `@@index([userId])`

#### References

- `userId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_totp_failure" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_failure_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "user_totp_failure_userId_idx" ON "user_totp_failure"("userId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userTotpFailure);
```

```sql
select
  "id",
  "userId",
  "createdAt"
from
  "user_totp_failure"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userTotpFailure);
```

```sql
select
  count(*)
from
  "user_totp_failure"
```

**findMany**: Every row with its relations

```ts
await db.query.userTotpFailure.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_totp_failure" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userTotpFailure.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."createdAt" as "createdAt"
from
  "user_totp_failure" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userTotpFailure).values({ userId: "example" });
```

```sql
insert into
  "user_totp_failure" ("id", "userId", "createdAt")
values
  (?, ?, ?)
-- params: ["<cuid(2)>","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userTotpFailure)
  .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
  .where(eq(userTotpFailure.id, "example"));
```

```sql
update "user_totp_failure"
set
  "createdAt" = ?
where
  "user_totp_failure"."id" = ?
-- params: ["2026-01-01T00:00:00.000+00:00","example"]
```

**delete**: Delete a row

```ts
await db.delete(userTotpFailure).where(eq(userTotpFailure.id, "example"));
```

```sql
delete from "user_totp_failure"
where
  "user_totp_failure"."id" = ?
-- params: ["example"]
```

</details>

<a id="model-UserTotpRecoveryCode"></a>

### UserTotpRecoveryCode

Table `user_totp_recovery_code`. まだ使われていないリカバリーコード。認証アプリを失くしたユーザーがログインするためのもの。
コードを使うと行を消すので、コードが使えるのは 1 回だけ。

![UserTotpRecoveryCode and the models it relates to](tables/UserTotpRecoveryCode.svg)

| Field       | Type       | Constraints                       | Default   | Description                                                                  |
| ----------- | ---------- | --------------------------------- | --------- | ---------------------------------------------------------------------------- |
| `id`        | `String`   | PK NOT NULL                       | `cuid(2)` | リカバリーコード ID（サーバーが発行する cuid2）                              |
| `userId`    | `String`   | NOT NULL → [User.id](#model-User) |           | ユーザー ID                                                                  |
| `codeHash`  | `String`   | UNIQUE NOT NULL                   |           | コードの SHA-256 ハッシュ。コードそのものは、発行したときに 1 回だけ見せる。 |
| `createdAt` | `DateTime` | NOT NULL                          | `now()`   | コードを発行した日時                                                         |

#### Indexes

- `@@index([userId])`

#### References

- `userId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "user_totp_recovery_code" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_totp_recovery_code_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_totp_recovery_code_codeHash_key" ON "user_totp_recovery_code"("codeHash");

CREATE INDEX "user_totp_recovery_code_userId_idx" ON "user_totp_recovery_code"("userId");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(userTotpRecoveryCode);
```

```sql
select
  "id",
  "userId",
  "codeHash",
  "createdAt"
from
  "user_totp_recovery_code"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(userTotpRecoveryCode);
```

```sql
select
  count(*)
from
  "user_totp_recovery_code"
```

**findMany**: Every row with its relations

```ts
await db.query.userTotpRecoveryCode.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."codeHash" as "codeHash",
  "d0"."createdAt" as "createdAt",
  (
    select
      json_object('id', "id", 'createdAt', "createdAt") as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."createdAt" as "createdAt"
        from
          "users" as "d1"
        where
          "d0"."userId" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "user"
from
  "user_totp_recovery_code" as "d0"
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.userTotpRecoveryCode.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."userId" as "userId",
  "d0"."codeHash" as "codeHash",
  "d0"."createdAt" as "createdAt"
from
  "user_totp_recovery_code" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(userTotpRecoveryCode).values({ userId: "example", codeHash: "example" });
```

```sql
insert into
  "user_totp_recovery_code" ("id", "userId", "codeHash", "createdAt")
values
  (?, ?, ?, ?)
-- params: ["<cuid(2)>","example","example","2026-01-01T00:00:00.000+00:00"]
```

**update**: Update a row

```ts
await db
  .update(userTotpRecoveryCode)
  .set({ codeHash: "example" })
  .where(eq(userTotpRecoveryCode.id, "example"));
```

```sql
update "user_totp_recovery_code"
set
  "codeHash" = ?
where
  "user_totp_recovery_code"."id" = ?
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(userTotpRecoveryCode).where(eq(userTotpRecoveryCode.id, "example"));
```

```sql
delete from "user_totp_recovery_code"
where
  "user_totp_recovery_code"."id" = ?
-- params: ["example"]
```

</details>
