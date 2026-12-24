import { readFileSync } from 'node:fs'

import { decodeJwt, decodeProtectedHeader, generateKeyPair, importJWK, SignJWT } from 'jose'
import { Secret, TOTP } from 'otpauth'

import { expect, test } from '../fixtures.ts'

test.describe('2 段階認証', () => {
  test(
    '認証アプリで有効にして、リカバリーコードを受け取る',
    { tag: '@gif-two-step-setup' },
    async ({ page, user }) => {
      await page.request.post('/api/session', {
        data: { email: user.email, password: user.password },
      })
      await page.goto('/')
      await page.getByRole('button', { name: '設定する' }).click()
      await expect(page.getByRole('img', { name: '認証アプリで読み取る QR コード' })).toBeVisible()
      const secret = await page.getByLabel('セットアップキー').innerText()
      const totp = new TOTP({ secret: Secret.fromBase32(secret) })

      // コードを確かめるまでは、有効にならない。
      const code = page.getByLabel('認証アプリに表示された 6 桁のコード')
      await code.fill(totp.generate({ timestamp: 0 }))
      await page.getByRole('button', { name: '有効にする' }).click()
      await expect(page.getByText('コードが違います。')).toBeVisible()
      await code.fill(totp.generate())
      await page.getByRole('button', { name: '有効にする' }).click()

      const recoveryCodes = page
        .getByRole('list', { name: 'リカバリーコード' })
        .getByRole('listitem')
      await expect(recoveryCodes).toHaveCount(10)
      const downloading = page.waitForEvent('download')
      await page.getByRole('link', { name: 'ダウンロード' }).click()
      const download = await downloading
      expect(download.suggestedFilename()).toBe('recovery-codes.txt')
      expect(
        readFileSync(await download.path(), 'utf8')
          .trim()
          .split('\n'),
      ).toEqual(await recoveryCodes.allInnerTexts())

      await page.getByRole('button', { name: 'コードを保管しました' }).click()
      await expect(page.getByRole('button', { name: '無効にする' })).toBeVisible()
    },
  )

  test('設定を途中でやめると、無効のまま', async ({ page, user }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.goto('/')
    await page.getByRole('button', { name: '設定する' }).click()
    await page.getByRole('button', { name: 'キャンセル' }).click()
    await expect(page.getByRole('button', { name: '設定する' })).toBeVisible()
  })

  test('始められなかった設定と、確かめられなかった設定', async ({ page, user, db, breakTable }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.goto('/')

    await page.route('**/api/me/totp', (route) => route.fulfill({ status: 500 }), { times: 1 })
    await page.getByRole('button', { name: '設定する' }).click()
    await expect(
      page.getByText('設定を始められませんでした。もう一度お試しください。'),
    ).toBeVisible()

    await page.getByRole('button', { name: '設定する' }).click()
    await page.getByLabel('認証アプリに表示された 6 桁のコード').fill('000000')
    await db.prepare("UPDATE user_totp_tmp SET expiresAt = '2020-01-01T00:00:00.000+00:00'").run()
    await page.getByRole('button', { name: '有効にする' }).click()
    await expect(page.getByText('設定の期限が切れました。もう一度始めてください。')).toBeVisible()

    await breakTable('user_totp_tmp')
    await page.getByRole('button', { name: '有効にする' }).click()
    await expect(page.getByText('有効にできませんでした。コードを確認してください。')).toBeVisible()
  })

  test(
    'ログインの 2 段階目で、認証アプリのコードを求める',
    { tag: '@gif-two-step-login' },
    async ({ page, context, user, authenticator }) => {
      await page.goto('/')
      await page.getByLabel('メールアドレス').fill(user.email)
      await page.getByLabel('パスワード').fill(user.password)
      await page.getByRole('button', { name: 'ログイン', exact: true }).click()
      await expect(page.getByRole('heading', { name: '2 段階認証' })).toBeVisible()
      // パスワードだけでは、まだログインしていない。
      expect((await context.cookies()).map((cookie) => cookie.name)).toEqual([
        '__Host-second_factor_token',
      ])
      expect((await page.request.get('/api/me')).status()).toBe(401)

      await page.getByLabel('コード').fill('000000')
      await page.getByRole('button', { name: '確認' }).click()
      await expect(
        page.getByText(
          'コードが違うか、ログインの期限が切れています。もう一度入力するか、ログインし直してください。',
        ),
      ).toBeVisible()

      await page.getByLabel('コード').fill(authenticator.totp.generate())
      await page.getByRole('button', { name: '確認' }).click()
      await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
      await expect(page.getByRole('listitem').filter({ hasText: 'この端末' })).toContainText(
        'Chrome（Windows）',
      )
      expect((await context.cookies()).map((cookie) => cookie.name).toSorted()).toEqual([
        '__Host-access_token',
        '__Host-refresh_token',
      ])
    },
  )

  test('リカバリーコードは、1 つにつき 1 回だけ使える', async ({
    request,
    user,
    authenticator,
  }) => {
    const [code] = authenticator.recoveryCodes
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const first = await request.post('/api/session/second-factor', { data: { code } })
    expect(first.status()).toBe(201)
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const second = await request.post('/api/session/second-factor', { data: { code } })
    expect(second.status()).toBe(401)
  })

  test('1 度使った認証アプリのコードは、もう使えない', async ({ request, user, authenticator }) => {
    const code = authenticator.totp.generate()
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const first = await request.post('/api/session/second-factor', { data: { code } })
    expect(first.status()).toBe(201)
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const second = await request.post('/api/session/second-factor', { data: { code } })
    expect(second.status()).toBe(401)
  })

  test('5 回続けて間違えると、正しいコードでもしばらく通らない', async ({
    page,
    user,
    authenticator,
    db,
  }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.goto('/second-factor')
    for (let count = 0; count < 5; count += 1) {
      const wrong = await page.request.post('/api/session/second-factor', {
        data: { code: '000000' },
      })
      expect(wrong.status()).toBe(401)
    }
    await page.getByLabel('コード').fill(authenticator.totp.generate())
    await page.getByRole('button', { name: '確認' }).click()
    await expect(
      page.getByText(
        'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。',
      ),
    ).toBeVisible()
    const locked = await page.request.post('/api/session/second-factor', {
      data: { code: authenticator.totp.generate() },
    })
    expect(Number(locked.headers()['retry-after'])).toBeGreaterThan(60 * 14)

    // 15 分たつと、また試せる。
    await db
      .prepare("UPDATE user_totp_failure SET createdAt = '2020-01-01T00:00:00.000+00:00'")
      .run()
    await page.getByRole('button', { name: '確認' }).click()
    await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
  })

  test('同時に送っても、5 回より多くは試せない', async ({ request, user, authenticator }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const statuses = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const response = await request.post('/api/session/second-factor', {
          data: { code: authenticator.totp.generate({ timestamp: 0 }) },
        })
        return response.status()
      }),
    )
    expect(statuses.filter((status) => status === 401)).toHaveLength(5)
    expect(statuses.filter((status) => status === 429)).toHaveLength(7)
  })

  test('同じコードを同時に送っても、通るのは 1 つだけ', async ({
    request,
    user,
    authenticator,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const token = cookies.find((cookie) => cookie.name === '__Host-second_factor_token')?.value
    const code = authenticator.totp.generate()
    const statuses = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const response = await request.post('/api/session/second-factor', {
          data: { code },
          headers: { cookie: `__Host-second_factor_token=${token}` },
        })
        return response.status()
      }),
    )
    expect(statuses.filter((status) => status === 201)).toHaveLength(1)
    expect(statuses.filter((status) => status === 401)).toHaveLength(3)
  })

  test('1 段階目を通っていなければ、コードは受け付けない', async ({
    page,
    server,
    user,
    authenticator,
  }) => {
    await page.goto('/second-factor')
    await page.getByLabel('コード').fill(authenticator.totp.generate())
    await page.getByRole('button', { name: '確認' }).click()
    await expect(page.getByText(/^コードが違うか、ログインの期限が切れています。/u)).toBeVisible()

    // 1 段階目を通ってから 10 分を過ぎたトークンと、偽物のトークン。
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    const { cookies } = await page.request.storageState()
    const token =
      cookies.find((cookie) => cookie.name === '__Host-second_factor_token')?.value ?? ''
    const claims = decodeJwt(token)
    const header = { alg: 'EdDSA', ...decodeProtectedHeader(token) }
    const key = await importJWK(JSON.parse(server.env['JWT_PRIVATE_KEY'] ?? ''))
    const { privateKey: otherKey } = await generateKeyPair('EdDSA')
    for (const refused of [
      await new SignJWT({ ...claims, exp: 1 }).setProtectedHeader(header).sign(key),
      await new SignJWT({ ...claims, sub: 'no-one' }).setProtectedHeader(header).sign(key),
      await new SignJWT(claims).setProtectedHeader(header).sign(otherKey),
    ]) {
      const response = await page.request.post('/api/session/second-factor', {
        data: { code: authenticator.totp.generate() },
        headers: { cookie: `__Host-second_factor_token=${refused}` },
      })
      expect(response.status()).toBe(401)
    }
  })

  test('コードを入れる前に、無効にしていたり退会していたら、ログインし直す', async ({
    request,
    user,
    authenticator,
    db,
  }) => {
    const code = authenticator.totp.generate()
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    await db.prepare('DELETE FROM user_totp').run()
    const turnedOff = await request.post('/api/session/second-factor', { data: { code } })
    expect(turnedOff.status()).toBe(401)
    await db.prepare('DELETE FROM user_active').run()
    const left = await request.post('/api/session/second-factor', { data: { code } })
    expect(left.status()).toBe(401)
  })

  test('無効にするにも、コードが要る', async ({ page, request, server, user, authenticator }) => {
    const [first, second] = authenticator.recoveryCodes
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.request.post('/api/session/second-factor', { data: { code: first } })
    await page.goto('/')
    const code = page.getByLabel('認証アプリのコード、またはリカバリーコード')

    await code.fill('000000')
    await page.getByRole('button', { name: '無効にする' }).click()
    await expect(page.getByText('コードが違います。')).toBeVisible()
    const wrong = await page.request.delete('/api/me/totp', {
      headers: { origin: server.origin, 'Second-Factor-Code': 'AAAA-AAAA-AAAA-AAAA' },
    })
    expect(await wrong.json()).toMatchObject({ status: 403, detail: 'コードが違います。' })

    await code.fill(second ?? '')
    await page.getByRole('button', { name: '無効にする' }).click()
    await expect(page.getByRole('button', { name: '設定する' })).toBeVisible()

    // 次からは、パスワードだけでログインできる。
    const login = await request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    expect(login.status()).toBe(201)
  })

  test('認証アプリのコードでも、無効にできる', async ({ page, user, authenticator }) => {
    const [recoveryCode] = authenticator.recoveryCodes
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.request.post('/api/session/second-factor', { data: { code: recoveryCode } })
    await page.goto('/')
    await page
      .getByLabel('認証アプリのコード、またはリカバリーコード')
      .fill(authenticator.totp.generate())
    await page.getByRole('button', { name: '無効にする' }).click()
    await expect(page.getByRole('button', { name: '設定する' })).toBeVisible()
  })

  test('無効にするときも、間違いが続くとロックする', async ({
    page,
    server,
    user,
    authenticator,
    breakTable,
  }) => {
    const [recoveryCode] = authenticator.recoveryCodes
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.request.post('/api/session/second-factor', { data: { code: recoveryCode } })
    await page.goto('/')
    for (let count = 0; count < 5; count += 1) {
      const wrong = await page.request.delete('/api/me/totp', {
        headers: { origin: server.origin, 'Second-Factor-Code': '000000' },
      })
      expect(await wrong.json()).toMatchObject({ status: 403, detail: 'コードが違います。' })
    }
    await page
      .getByLabel('認証アプリのコード、またはリカバリーコード')
      .fill(authenticator.totp.generate())
    await page.getByRole('button', { name: '無効にする' }).click()
    await expect(
      page.getByText(/^コードの間違いが続いたため、しばらく受け付けません。/u),
    ).toBeVisible()

    await breakTable('user_totp')
    await page.getByRole('button', { name: '無効にする' }).click()
    await expect(page.getByText('無効にできませんでした。コードを確認してください。')).toBeVisible()
  })

  test('2 重に有効にも、2 重に無効にもできない', async ({ request, user, db }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const code = '000000'
    const notEnabled = await request.delete('/api/me/totp', {
      headers: { 'Second-Factor-Code': code },
    })
    expect(notEnabled.status()).toBe(409)
    const notStarted = await request.put('/api/me/totp', { data: { code } })
    expect(notStarted.status()).toBe(409)

    // 別の端末で、同じ設定を先に確かめ終えていた。
    const { secret } = await (await request.post('/api/me/totp')).json()
    const tmp = await db
      .prepare('SELECT * FROM user_totp_tmp ORDER BY createdAt DESC LIMIT 1')
      .first()
    const totp = new TOTP({ secret: Secret.fromBase32(secret) })
    const enabled = await request.put('/api/me/totp', { data: { code: totp.generate() } })
    expect(enabled.status()).toBe(200)
    await db
      .prepare(`INSERT INTO user_totp_tmp (${Object.keys(tmp ?? {}).join()}) VALUES (?, ?, ?, ?)`)
      .bind(...Object.values(tmp ?? {}))
      .run()
    const again = await request.put('/api/me/totp', { data: { code: totp.generate() } })
    expect(again.status()).toBe(409)
    const restarted = await request.post('/api/me/totp')
    expect(restarted.status()).toBe(409)
  })

  // ほとんど同時に届いた別のリクエストが、確かめた後に割り込んだとき。
  test('数える枠や使ったコードを、ほかのリクエストに先に取られた', async ({
    request,
    user,
    authenticator,
    interceptWrite,
  }) => {
    const [recoveryCode] = authenticator.recoveryCodes
    const code = authenticator.totp.generate()
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    await request.post('/api/session/second-factor', { data: { code: recoveryCode } })
    await request.post('/api/session', { data: { email: user.email, password: user.password } })

    await interceptWrite(
      'INSERT',
      'user_totp_use',
      "ABORT, 'UNIQUE constraint failed: user_totp_use'",
    )
    const usedLogin = await request.post('/api/session/second-factor', { data: { code } })
    expect(usedLogin.status()).toBe(401)
    const usedTurnOff = await request.delete('/api/me/totp', {
      headers: { 'Second-Factor-Code': code },
    })
    expect(usedTurnOff.status()).toBe(403)

    await interceptWrite('INSERT', 'user_totp_failure', 'IGNORE')
    const fullLogin = await request.post('/api/session/second-factor', { data: { code } })
    expect(fullLogin.status()).toBe(429)
    const fullTurnOff = await request.delete('/api/me/totp', {
      headers: { 'Second-Factor-Code': code },
    })
    expect(fullTurnOff.status()).toBe(429)
  })

  test('保存してある秘密を読めなければ、コードを確かめずに失敗する', async ({
    page,
    user,
    authenticator,
    db,
    logs,
  }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await db.prepare("UPDATE user_totp SET encryptedSecret = 'broken'").run()
    await page.goto('/second-factor')
    await page.getByLabel('コード').fill(authenticator.totp.generate())
    await page.getByRole('button', { name: '確認' }).click()
    await expect(
      page.getByText('ログインできませんでした。コードを確認してください。'),
    ).toBeVisible()
    expect(logs.join('\n')).toContain('想定外のエラー')
  })
})
