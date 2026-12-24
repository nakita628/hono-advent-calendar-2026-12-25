import { randomInt, randomUUID } from 'node:crypto'

import { expect, test } from '../fixtures.ts'

test.describe('パスワードの再設定', () => {
  test(
    'メールのリンクからパスワードを変えると、ほかのログインはすべて終わる',
    {
      tag: '@gif-password-reset',
    },
    async ({ page, request, server, user }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      const { cookies } = await request.storageState()
      const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value

      await page.goto('/')
      await page.getByRole('link', { name: 'パスワードを忘れた方はこちら' }).click()
      // ログインの画面にも、同じ名前の欄がある。
      await expect(page.getByRole('heading', { name: 'パスワードの再設定' })).toBeVisible()
      await page.getByLabel('メールアドレス').fill(user.email)
      await page.getByRole('button', { name: '再設定のメールを送る' }).click()
      await expect(page.getByRole('heading', { name: 'メールを確認してください' })).toBeVisible()

      const mail = await server.readMail(user.email)
      expect(mail).toMatchObject({
        subject: 'パスワードの再設定',
        link: expect.stringMatching(`^${server.origin}/reset-password#token=[0-9a-f]{64}$`),
      })
      // 届いたメールを開いて、リンクを押す。
      await page.goto(`data:text/html;charset=utf-8,${encodeURIComponent(mail.html)}`)
      await page.getByRole('link').click()
      await page.getByLabel('新しいパスワード（8文字以上）').fill('brand-new-password')
      await page.getByRole('button', { name: 'パスワードを変更' }).click()
      await expect(page.getByText('パスワードを変更しました').first()).toBeVisible()

      // 持ち主には、変わったことを知らせる。
      expect((await server.readMail(user.email)).subject).toBe('パスワードが変更されました')

      const other = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${refreshToken}` },
      })
      expect(other.status()).toBe(401)

      await page.goto('/')
      await page.getByLabel('メールアドレス').fill(user.email)
      await page.getByLabel('パスワード').fill(user.password)
      await page.getByRole('button', { name: 'ログイン', exact: true }).click()
      await expect(page.getByText(/^ログインできませんでした。/u)).toBeVisible()
      await page.getByLabel('パスワード').fill('brand-new-password')
      await page.getByRole('button', { name: 'ログイン', exact: true }).click()
      await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
    },
  )

  test('1 つ使うと、ほかのリンクも使えなくなる', async ({ page, request, server, user }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    const first = await server.readMail(user.email)
    await request.post('/api/password-resets', { data: { email: user.email } })
    const second = await server.readMail(user.email)
    const changed = await request.put('/api/password', {
      data: { token: second.link.slice(-64), password: 'brand-new-password' },
    })
    expect(changed.status()).toBe(204)

    await page.goto(first.link)
    await page.getByLabel('新しいパスワード（8文字以上）').fill('another-password')
    await page.getByRole('button', { name: 'パスワードを変更' }).click()
    await expect(
      page.getByText('リンクが無効か、期限が切れています。もう一度メールを受け取ってください。'),
    ).toBeVisible()
    await page.getByRole('link', { name: 'もう一度メールを受け取る' }).click()
    await expect(page.getByRole('heading', { name: 'パスワードの再設定' })).toBeVisible()
  })

  test('次の画面に移るまでの間に、リンクのエラーを出さない', async ({
    page,
    request,
    server,
    user,
  }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    await page.goto((await server.readMail(user.email)).link)

    // 次の画面のコードが届くのを遅らせて、移る途中の画面を見る。URL のトークンは、もう消えている。
    const slow = Promise.withResolvers<void>()
    await page.route('**/assets/*.js', async (route) => {
      await slow.promise
      await route.continue()
    })
    const loading = page.waitForRequest('**/assets/*.js')
    await page.getByRole('link', { name: 'もう一度メールを受け取る' }).click()
    await loading
    await expect(page).toHaveURL('/forgot-password')
    await page.evaluate(
      () => new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted))),
    )
    await expect(page.getByRole('alert')).toBeHidden()

    slow.resolve()
    await expect(page.getByRole('heading', { name: 'パスワードの再設定' })).toBeVisible()
  })

  test('30 分を過ぎたリンクは使えない', async ({ request, server, user, db }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    const { link } = await server.readMail(user.email)
    await db
      .prepare("UPDATE user_password_reset SET expiresAt = '2020-01-01T00:00:00.000+00:00'")
      .run()
    const response = await request.put('/api/password', {
      data: { token: link.slice(-64), password: 'brand-new-password' },
    })
    expect(response.status()).toBe(401)
  })

  test('トークンの無いリンクでは、やり直しを案内する', async ({ page }) => {
    await page.goto('/reset-password')
    await expect(
      page.getByText('リンクが正しくありません。もう一度メールを受け取ってください。'),
    ).toBeVisible()
    await page.getByRole('link', { name: 'パスワードを再設定' }).click()
    await page.getByRole('link', { name: 'ログインに戻る' }).click()
    await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
  })

  test('パスワードの無いアドレスには、送らずに同じ画面を出す', async ({
    page,
    server,
    answers,
  }) => {
    // GitHub だけでログインするユーザーと、登録していないアドレス。
    const email = `${randomUUID()}@example.com`
    answers.set('api.github.com/user', {
      status: 200,
      body: { id: randomInt(1e9), login: 'taro', name: null },
    })
    answers.set('api.github.com/user/emails', {
      status: 200,
      body: [{ email, primary: true, verified: true }],
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'GitHub でログイン' }).click()
    await page.getByRole('link', { name: '認可する' }).click()
    await expect(page.getByRole('heading', { name: 'ようこそ、taro さん' })).toBeVisible()

    for (const address of [email, `unknown-${email}`]) {
      await page.goto('/forgot-password')
      await page.getByLabel('メールアドレス').fill(address)
      await page.getByRole('button', { name: '再設定のメールを送る' }).click()
      await expect(page.getByRole('heading', { name: 'メールを確認してください' })).toBeVisible()
      await expect(page.getByText(address)).toBeVisible()
      expect(server.countMails(address)).toBe(0)
    }
    await page.getByRole('link', { name: 'ログインに戻る' }).click()
    await expect(page.getByRole('heading', { name: 'ようこそ、taro さん' })).toBeVisible()
  })

  test('API が受け付けないアドレスには、送れなかったと伝える', async ({ page }) => {
    await page.goto('/forgot-password')
    await page.getByLabel('メールアドレス').fill('taro@localhost')
    await page.getByRole('button', { name: '再設定のメールを送る' }).click()
    await expect(
      page.getByText('メールを送れませんでした。メールアドレスを確認してください。'),
    ).toBeVisible()
  })

  test('同じ宛先へは、1 分に 5 通までしか送らない', async ({ request, server, user, logs }) => {
    // 登録のメールと合わせて数える。どこで分をまたいでも、11 回のうちに必ず上限を超える。
    for (let count = 0; count < 11; count += 1) {
      const response = await request.post('/api/password-resets', { data: { email: user.email } })
      expect(response.status()).toBe(202)
    }
    await expect
      .poll(() => logs.join('\n'))
      .toContain('メールを送りませんでした（同じ宛先への回数制限）')
    expect(server.countMails(user.email)).toBeLessThan(11)
  })

  test('メールを送れなかったら、ログに残す', async ({ request, user, answers, logs }) => {
    // 応答は先に返しているので、頼んだ人には分からない。
    answers.set('resend.test/emails', {
      status: 422,
      body: { statusCode: 422, name: 'validation_error', message: 'E2E' },
    })
    const response = await request.post('/api/password-resets', { data: { email: user.email } })
    expect(response.status()).toBe(202)
    await expect.poll(() => logs.join('\n')).toContain('validation_error')
  })

  test('変更の途中でデータベースが失敗したら、そう伝える', async ({
    page,
    request,
    server,
    user,
    breakTable,
  }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    const { link } = await server.readMail(user.email)
    await page.goto(link)
    await breakTable('user_password_reset')
    await page.getByLabel('新しいパスワード（8文字以上）').fill('brand-new-password')
    await page.getByRole('button', { name: 'パスワードを変更' }).click()
    await expect(
      page.getByText('パスワードを変更できませんでした。入力内容を確認してください。'),
    ).toBeVisible()
  })

  test('お知らせを送れなくても、パスワードは変わる', async ({
    request,
    server,
    user,
    answers,
    logs,
  }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    const { link } = await server.readMail(user.email)
    answers.set('resend.test/emails', 'disconnect')
    const changed = await request.put('/api/password', {
      data: { token: link.slice(-64), password: 'brand-new-password' },
    })
    expect(changed.status()).toBe(204)
    expect(logs.join('\n')).toContain('パスワード変更のお知らせメールを送れませんでした')
    const login = await request.post('/api/session', {
      data: { email: user.email, password: 'brand-new-password' },
    })
    expect(login.status()).toBe(201)
  })

  test('再設定の途中で退会していたら、パスワードは変えられない', async ({
    request,
    server,
    user,
  }) => {
    await request.post('/api/password-resets', { data: { email: user.email } })
    const { link } = await server.readMail(user.email)
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    expect((await request.delete('/api/me')).status()).toBe(204)
    const response = await request.put('/api/password', {
      data: { token: link.slice(-64), password: 'brand-new-password' },
    })
    expect(response.status()).toBe(401)
  })
})
