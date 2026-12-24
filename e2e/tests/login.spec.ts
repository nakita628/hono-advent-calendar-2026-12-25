import { expect, test } from '../fixtures.ts'

test.describe('ログイン', () => {
  test(
    'パスワードでログインして、ログアウトする',
    { tag: '@gif-login' },
    async ({ page, context, user }) => {
      await page.goto('/')
      await page.getByLabel('メールアドレス').fill(user.email)
      await page.getByLabel('パスワード').fill(user.password)
      await page.getByRole('button', { name: 'ログイン', exact: true }).click()
      await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
      await expect(page.getByRole('listitem').filter({ hasText: 'この端末' })).toContainText(
        'Chrome（Windows）',
      )

      // トークンは Cookie だけに入る。画面のスクリプトからは読めず、ほかのサイトからは送られない。
      const cookies = await context.cookies()
      expect(cookies.map((cookie) => cookie.name).toSorted()).toEqual([
        '__Host-access_token',
        '__Host-refresh_token',
      ])
      for (const cookie of cookies) {
        expect(cookie).toMatchObject({
          httpOnly: true,
          secure: true,
          sameSite: 'Strict',
          path: '/',
        })
      }
      expect(await page.evaluate(() => document.cookie)).toBe('')

      // 開き直しても、ログインしたまま。
      await page.reload()
      await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()

      await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
      expect(await context.cookies()).toEqual([])
    },
  )

  test('アドレスが違っても、パスワードが違っても、同じように断る', async ({ page, user }) => {
    await page.goto('/')
    await page.getByLabel('メールアドレス').fill(user.email)
    await page.getByLabel('パスワード').fill('wrong-password')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    const message = page.getByText(
      'ログインできませんでした。メールアドレスとパスワードを確認してください。',
    )
    await expect(message).toBeVisible()

    await page.getByLabel('メールアドレス').fill(`unknown-${user.email}`)
    const answered = page.waitForResponse('/api/session')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    expect((await answered).status()).toBe(401)
    await expect(message).toBeVisible()
  })

  test('同じアドレスでは、1 分に 10 回までしか試せない', async ({ page, request, user }) => {
    // 数えるのは時計の 1 分ごと。どこで分をまたいでも、21 回のうちに必ず上限を超える。
    await expect(async () => {
      const response = await request.post('/api/session', {
        data: { email: user.email, password: 'wrong-password' },
      })
      expect(response.status()).toBe(429)
      expect(response.headers()['retry-after']).toBe('60')
    }).toPass({ intervals: [0], timeout: 20_000 })

    // 正しいパスワードでも、待つまでは入れない。
    await page.goto('/')
    await page.getByLabel('メールアドレス').fill(user.email)
    await page.getByLabel('パスワード').fill(user.password)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(
      page.getByText('ログインの試行が多すぎます。1 分ほど待ってからやり直してください。'),
    ).toBeVisible()
  })

  test('ログインしているかどうかが分からないときは、ログイン画面を出さない', async ({
    page,
    user,
    breakTable,
  }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await breakTable('user_active')
    // 失敗したら 3 回まで、間を空けて試し直す。時計を進めて待つ。
    await page.clock.install()
    await page.goto('/')
    await expect(page.getByText('読み込み中…')).toBeVisible()
    await expect(async () => {
      await page.clock.fastForward(5000)
      await expect(
        page.getByText('読み込めませんでした。しばらくしてから再読み込みしてください。'),
      ).toBeVisible({ timeout: 100 })
    }).toPass()
  })

  test('サーバーに届かないときも、ログイン画面を出さない', async ({ page }) => {
    await page.route('**/api/me', (route) => route.abort())
    await page.clock.install()
    await page.goto('/')
    await expect(async () => {
      await page.clock.fastForward(5000)
      await expect(
        page.getByText('読み込めませんでした。しばらくしてから再読み込みしてください。'),
      ).toBeVisible({ timeout: 100 })
    }).toPass()
  })

  test('ログアウトに失敗したら、ログインしたままにする', async ({ page, user, breakTable }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.goto('/')
    await breakTable('user_refresh_token_family')
    await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
    await expect(
      page.getByText('ログアウトできませんでした。もう一度お試しください。'),
    ).toBeVisible()
    await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
  })
})

test.describe('入口の検証', () => {
  test('ほかのサイトからのリクエストは受け付けない', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const response = await request.delete('/api/session', {
      headers: { origin: 'https://evil.example' },
    })
    expect(response.status()).toBe(403)
    expect((await request.get('/api/me')).status()).toBe(200)

    // ほかのサイトのフォームから、攻撃者のアカウントにログインさせる。
    const form = await request.post('/api/session', {
      form: { email: user.email, password: user.password },
      headers: { origin: 'https://evil.example' },
    })
    expect(form.status()).toBe(403)
  })

  test('形の違うリクエストには、どこが違うかを返す', async ({ request }) => {
    const response = await request.post('/api/session', { data: { email: 'taro', password: '' } })
    expect(response.status()).toBe(422)
    expect(response.headers()['content-type']).toBe('application/problem+json')
    const problem = await response.json()
    expect(problem).toMatchObject({ title: 'Validation Failed', instance: '/api/session' })
    expect(problem.errors.map((error: { field: string }) => error.field)).toContain('email')
  })
})

test.describe('画面の起動', () => {
  test('ページの土台が無ければ、画面を作らずに失敗する', async ({ page }) => {
    await page.route('/', async (route) => {
      const response = await route.fetch()
      const html = await response.text()
      await route.fulfill({ response, body: html.replace('id="root"', 'id="other"') })
    })
    const failed = page.waitForEvent('pageerror')
    await page.goto('/')
    expect((await failed).message).toBe('ルート要素が見つかりません')
  })
})
