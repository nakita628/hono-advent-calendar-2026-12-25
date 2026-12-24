import { randomInt, randomUUID } from 'node:crypto'

import { Secret, TOTP } from 'otpauth'

import { expect, test } from '../fixtures.ts'

// 問い合わせを 1 つだけ失敗させて、どの段階で失敗しても 500 になり、原因がログに残ることを確かめる。
// 表の 2 列目は失敗させる操作で、`ALL` は読み込みも書き込みも失敗する。

test.describe('データベースの障害', () => {
  for (const [step, event, table] of [
    ['ユーザーを探す', 'ALL', 'user_login_hashed_password'],
    ['ログインを始める', 'INSERT', 'user_refresh_token_family'],
  ] as const) {
    test(`ログイン: ${step}`, async ({ request, user, breakTable, interceptWrite, logs }) => {
      await (event === 'ALL' ? breakTable(table) : interceptWrite(event, table))
      const response = await request.post('/api/session', {
        data: { email: user.email, password: user.password },
      })
      expect(response.status()).toBe(500)
      expect(await response.json()).toMatchObject({
        status: 500,
        detail: '予期しないエラーが発生しました。',
      })
      expect(logs.join('\n')).toContain(table)
    })
  }

  for (const [step, event, table] of [
    ['トークンを探す', 'ALL', 'user_refresh_token_family'],
    ['トークンを置き換える', 'INSERT', 'user_refresh_token'],
  ] as const) {
    test(`トークンの更新: ${step}。障害では、ログアウトさせない`, async ({
      request,
      user,
      breakTable,
      interceptWrite,
      logs,
    }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      const { cookies } = await request.storageState()
      const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
      await (event === 'ALL' ? breakTable(table) : interceptWrite(event, table))
      const response = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${refreshToken}` },
      })
      expect(response.status()).toBe(500)
      expect(response.headers()['set-cookie']).toBeUndefined()
      expect(logs.join('\n')).toContain(table)
    })
  }

  for (const [step, method, path] of [
    ['一覧を読む', 'GET', '/api/me/devices'],
    ['1 台をログアウトさせる', 'DELETE', '/api/me/devices/rf9a2b3c4d5e6f7g8h9i0j1k'],
    ['ほかの端末をすべてログアウトさせる', 'DELETE', '/api/me/devices'],
  ] as const) {
    test(`ログイン中の端末: ${step}`, async ({ request, user, breakTable, logs }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      await breakTable('user_refresh_token_family')
      const response = await request.fetch(path, { method })
      expect(response.status()).toBe(500)
      expect(logs.join('\n')).toContain('user_refresh_token_family')
    })
  }

  // 応答は先に返しているので、頼んだ人には 202 しか見えない。
  for (const [name, path, event, table] of [
    ['登録のメール: アドレスを探す', '/api/email-verifications', 'ALL', 'user_email'],
    ['再設定のメール: ユーザーを探す', '/api/password-resets', 'ALL', 'user_login_hashed_password'],
    ['再設定のメール: リンクを残す', '/api/password-resets', 'INSERT', 'user_password_reset'],
  ] as const) {
    test(name, async ({ request, user, breakTable, interceptWrite, logs }) => {
      await (event === 'ALL' ? breakTable(table) : interceptWrite(event, table))
      const response = await request.post(path, { data: { email: user.email } })
      expect(response.status()).toBe(202)
      await expect.poll(() => logs.join('\n')).toContain(table)
    })
  }

  test('登録のメール: 仮登録を残す', async ({ request, server, breakTable, logs }) => {
    const email = `${randomUUID()}@example.com`
    await breakTable('user_tmp')
    const response = await request.post('/api/email-verifications', { data: { email } })
    expect(response.status()).toBe(202)
    await expect.poll(() => logs.join('\n')).toContain('user_tmp')
    expect(server.countMails(email)).toBe(0)
  })

  test('登録: ユーザーを作る', async ({ request, server, interceptWrite, logs }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    await interceptWrite('INSERT', 'user_login_hashed_password')
    const data = {
      token: link.slice(-64),
      name: '山田 太郎',
      password: 'correct-horse-battery-staple',
    }
    const failed = await request.post('/api/users', { data })
    expect(failed.status()).toBe(500)
    expect(logs.join('\n')).toContain('user_login_hashed_password')
  })

  test('パスワードの再設定: 置き換える', async ({
    request,
    server,
    user,
    interceptWrite,
    logs,
  }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    const { link } = await server.readMail(user.email)
    await interceptWrite('INSERT', 'user_login_hashed_password')
    const failed = await request.put('/api/password', {
      data: { token: link.slice(-64), password: 'brand-new-password' },
    })
    expect(failed.status()).toBe(500)
    expect(logs.join('\n')).toContain('user_login_hashed_password')
    // 1 トランザクションなので、古いパスワードは消えていない。
    const login = await request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    expect(login.status()).toBe(201)
  })

  test('2 段階認証の設定: 始める、有効にする', async ({ request, user, interceptWrite, logs }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { secret } = await (await request.post('/api/me/totp')).json()
    await interceptWrite('INSERT', 'user_totp_tmp')
    expect((await request.post('/api/me/totp')).status()).toBe(500)
    expect(logs.join('\n')).toContain('user_totp_tmp')

    const code = new TOTP({ secret: Secret.fromBase32(secret) }).generate()
    await interceptWrite('INSERT', 'user_totp')
    const enabled = await request.put('/api/me/totp', { data: { code } })
    expect(enabled.status()).toBe(500)
    expect(logs.join('\n')).toContain('INSERT user_totp')
  })

  for (const [step, event, table, kind] of [
    ['試行を数える', 'INSERT', 'user_totp_failure', 'totp'],
    ['リカバリーコードを使う', 'DELETE', 'user_totp_recovery_code', 'recovery'],
    ['コードを使用済みにする', 'INSERT', 'user_totp_use', 'totp'],
    ['数えた試行を取り消す', 'DELETE', 'user_totp_failure', 'totp'],
  ] as const) {
    test(`ログインの 2 段階目: ${step}`, async ({
      request,
      user,
      authenticator,
      interceptWrite,
      logs,
    }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      await interceptWrite(event, table)
      const response = await request.post('/api/session/second-factor', {
        data: {
          code: kind === 'totp' ? authenticator.totp.generate() : authenticator.recoveryCodes[0],
        },
      })
      expect(response.status()).toBe(500)
      expect(logs.join('\n')).toContain(table)
    })
  }

  for (const [step, event, table] of [
    ['コードを使用済みにする', 'INSERT', 'user_totp_use'],
    ['秘密を消す', 'DELETE', 'user_totp'],
  ] as const) {
    test(`2 段階認証を無効にする: ${step}`, async ({
      request,
      user,
      authenticator,
      interceptWrite,
      logs,
    }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      await request.post('/api/session/second-factor', {
        data: { code: authenticator.recoveryCodes[0] },
      })
      await interceptWrite(event, table)
      const response = await request.delete('/api/me/totp', {
        headers: { 'Second-Factor-Code': authenticator.totp.generate() },
      })
      expect(response.status()).toBe(500)
      expect(logs.join('\n')).toContain(table)
    })
  }

  for (const [provider, table, accountUrls] of [
    [
      'GitHub',
      'user_login_github',
      (id: number, email: string) => ({
        'api.github.com/user': { id, login: 'taro', name: null },
        'api.github.com/user/emails': [{ email, primary: true, verified: true }],
      }),
    ],
    [
      'Google',
      'user_login_google',
      (id: number, email: string) => ({
        'openidconnect.googleapis.com/v1/userinfo': {
          sub: String(id),
          email,
          email_verified: true,
        },
      }),
    ],
  ] as const) {
    for (const step of ['ユーザーを探す', 'ユーザーを作る'] as const) {
      test(`${provider} でログイン: ${step}`, async ({
        page,
        answers,
        breakTable,
        interceptWrite,
        logs,
      }) => {
        const accounts = accountUrls(randomInt(1e9), `${randomUUID()}@example.com`)
        for (const [url, body] of Object.entries(accounts)) {
          answers.set(url, { status: 200, body })
        }
        await (step === 'ユーザーを探す' ? breakTable(table) : interceptWrite('INSERT', table))
        await page.goto('/')
        await page.getByRole('link', { name: `${provider} でログイン` }).click()
        const failed = page.waitForResponse(/\/callback\?/u)
        await page.getByRole('link', { name: '認可する' }).click()
        expect((await failed).status()).toBe(500)
        expect(logs.join('\n')).toContain(table)
      })
    }

    test(`${provider} でログイン: 作る直前に、別の人がそのアドレスを取っていた`, async ({
      page,
      answers,
      interceptWrite,
    }) => {
      const accounts = accountUrls(randomInt(1e9), `${randomUUID()}@example.com`)
      for (const [url, body] of Object.entries(accounts)) {
        answers.set(url, { status: 200, body })
      }
      await interceptWrite('INSERT', table, "ABORT, 'UNIQUE constraint failed: user_email.email'")
      await page.goto('/')
      await page.getByRole('link', { name: `${provider} でログイン` }).click()
      await page.getByRole('link', { name: '認可する' }).click()
      await expect(page.getByText('外部アカウントでログインできませんでした。')).toBeVisible()
    })
  }
})
