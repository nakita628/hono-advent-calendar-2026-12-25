import { createHash, randomUUID } from 'node:crypto'

import { expect, test } from '../fixtures.ts'

test.describe('登録', () => {
  test(
    'メールのリンクから登録すると、そのままログインする',
    { tag: '@gif-signup' },
    async ({ page, server, db }) => {
      const email = `taro-${randomUUID().slice(0, 8)}@example.com`
      await page.goto('/')
      await page.getByRole('button', { name: 'アカウントを作成' }).click()
      await page.getByLabel('メールアドレス').fill(email)
      await page.getByRole('button', { name: '登録のメールを送る' }).click()
      await expect(page.getByRole('heading', { name: 'メールを確認してください' })).toBeVisible()

      const mail = await server.readMail(email)
      expect(mail).toMatchObject({
        from: 'E2E <auth@example.com>',
        subject: '登録を完了してください',
        link: expect.stringMatching(`^${server.origin}/signup#token=[0-9a-f]{64}$`),
      })
      expect(mail.html).toContain(`<a href="${mail.link}">`)
      // 保存するのはハッシュだけ。テーブルを見られても、他人の登録は終えられない。
      const token = mail.link.slice(-64)
      const tmp = await db.prepare('SELECT * FROM user_tmp WHERE email = ?').bind(email).first()
      expect(tmp?.['tokenHash']).toBe(createHash('sha256').update(token).digest('hex'))

      // 届いたメールを開いて、リンクを押す。
      await page.goto(`data:text/html;charset=utf-8,${encodeURIComponent(mail.html)}`)
      await page.getByRole('link').click()
      await page.getByLabel('名前').fill('山田 太郎')
      await page.getByLabel('パスワード（8文字以上）').fill('correct-horse-battery-staple')
      await page.getByRole('button', { name: '登録', exact: true }).click()

      await expect(page.getByRole('heading', { name: 'ようこそ、山田 太郎 さん' })).toBeVisible()
      await expect(page.getByText(email)).toBeVisible()
      await expect(page.getByRole('listitem').filter({ hasText: 'この端末' })).toContainText(
        'Chrome（Windows）',
      )
    },
  )

  test('登録とログインの画面を行き来できる', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'アカウントを作成' }).click()
    await expect(page.getByRole('heading', { name: '登録' })).toBeVisible()
    await page.getByRole('button', { name: 'アカウントをお持ちの方はこちら' }).click()
    await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
  })

  test('API が受け付けないアドレスには、メールを送らない', async ({ page, server }) => {
    // ブラウザの検証は通るが、API はドメインに「.」を求める。
    const email = `${randomUUID()}@localhost`
    await page.goto('/')
    await page.getByRole('button', { name: 'アカウントを作成' }).click()
    await page.getByLabel('メールアドレス').fill(email)
    await page.getByRole('button', { name: '登録のメールを送る' }).click()
    await expect(
      page.getByText('メールを送れませんでした。メールアドレスを確認してください。'),
    ).toBeVisible()
    expect(server.countMails(email)).toBe(0)
  })

  test('登録済みのアドレスには、お知らせだけを送る', async ({ page, server, user }) => {
    // 画面は、未登録のアドレスのときと同じ。登録の有無は、アドレスの持ち主にしか分からない。
    await page.goto('/')
    await page.getByRole('button', { name: 'アカウントを作成' }).click()
    await page.getByLabel('メールアドレス').fill(user.email.toUpperCase())
    await page.getByRole('button', { name: '登録のメールを送る' }).click()
    await expect(page.getByRole('heading', { name: 'メールを確認してください' })).toBeVisible()

    const notice = await server.readMail(user.email)
    expect(notice.subject).toBe('すでにアカウントがあります')
    expect(notice.text).not.toContain('token')
  })

  test('登録してから次の画面に移るまでの間に、リンクのエラーを出さない', async ({
    page,
    request,
    server,
  }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    await page.goto((await server.readMail(email)).link)
    await page.getByLabel('名前').fill('山田 太郎')
    await page.getByLabel('パスワード（8文字以上）').fill('correct-horse-battery-staple')

    // 次の画面のコードが届くのを遅らせて、移る途中の画面を見る。URL のトークンは、もう消えている。
    const slow = Promise.withResolvers<void>()
    await page.route('**/assets/*.js', async (route) => {
      await slow.promise
      await route.continue()
    })
    const loading = page.waitForRequest('**/assets/*.js')
    await page.getByRole('button', { name: '登録', exact: true }).click()
    await loading
    await expect(page).toHaveURL('/')
    await page.evaluate(
      () => new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted))),
    )
    await expect(page.getByRole('alert')).toBeHidden()

    slow.resolve()
    await expect(page.getByRole('heading', { name: 'ようこそ、山田 太郎 さん' })).toBeVisible()
  })

  test('リンクは 1 回しか使えない', async ({ page, request, server }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    const registered = await request.post('/api/users', {
      data: { token: link.slice(-64), name: '山田 太郎', password: 'correct-horse-battery-staple' },
    })
    expect(registered.status()).toBe(201)

    await page.goto(link)
    await page.getByLabel('名前').fill('別の人')
    await page.getByLabel('パスワード（8文字以上）').fill('another-password')
    await page.getByRole('button', { name: '登録', exact: true }).click()
    await expect(
      page.getByText('リンクが無効か、期限が切れています。もう一度登録を始めてください。'),
    ).toBeVisible()
  })

  test('同じリンクを同時に使っても、登録するのは 1 人だけ', async ({ request, server }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    const statuses = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const response = await request.post('/api/users', {
          data: {
            token: link.slice(-64),
            name: '山田 太郎',
            password: 'correct-horse-battery-staple',
          },
        })
        return response.status()
      }),
    )
    expect(statuses.filter((status) => status === 201)).toHaveLength(1)
    // 遅れたリクエストから見ると、リンクが使用済み（401）か、アドレスが登録済み（409）になっている。
    expect(statuses.filter((status) => status === 401 || status === 409)).toHaveLength(3)
  })

  test('24 時間を過ぎたリンクは使えない', async ({ request, server, db }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    await db
      .prepare("UPDATE user_tmp SET expiresAt = '2020-01-01T00:00:00.000+00:00' WHERE email = ?")
      .bind(email)
      .run()
    const response = await request.post('/api/users', {
      data: { token: link.slice(-64), name: '山田 太郎', password: 'correct-horse-battery-staple' },
    })
    expect(response.status()).toBe(401)
  })

  for (const [name, password] of [
    ['7 文字', 'x'.repeat(7)],
    ['73 文字', 'x'.repeat(73)],
    // bcrypt は 72 バイトまでしか読まない。文字数では収まっていても、黙って切り捨てない。
    ['25 文字で 75 バイト', 'あ'.repeat(25)],
  ] as const) {
    test(`${name}のパスワードでは登録できない`, async ({ request }) => {
      const response = await request.post('/api/users', {
        data: { token: 'f'.repeat(64), name: '山田 太郎', password },
      })
      expect(response.status()).toBe(422)
      const { errors } = await response.json()
      expect(new Set(errors.map((error: { field: string }) => error.field))).toEqual(
        new Set(['password']),
      )
    })
  }

  test('トークンの無いリンクでは、登録のやり直しを案内する', async ({ page }) => {
    await page.goto('/signup')
    await expect(
      page.getByText('リンクが正しくありません。もう一度登録を始めてください。'),
    ).toBeVisible()
    await page.getByRole('link', { name: 'トップページへ' }).click()
    await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
  })

  test('リンクを開くまでの間に、そのアドレスが登録されていたら登録できない', async ({
    page,
    request,
    server,
    answers,
  }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    // 同じアドレスの GitHub アカウントで、先に登録する。
    answers.set('api.github.com/user', { status: 200, body: { id: 1, login: 'taro', name: null } })
    answers.set('api.github.com/user/emails', {
      status: 200,
      body: [{ email, primary: true, verified: true }],
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'GitHub でログイン' }).click()
    await page.getByRole('link', { name: '認可する' }).click()
    await expect(page.getByRole('heading', { name: 'ようこそ、taro さん' })).toBeVisible()

    await page.goto(link)
    await page.getByLabel('名前').fill('山田 太郎')
    await page.getByLabel('パスワード（8文字以上）').fill('correct-horse-battery-staple')
    await page.getByRole('button', { name: '登録', exact: true }).click()
    await expect(page.getByText('このメールアドレスはすでに登録されています。')).toBeVisible()
  })

  test('同じ宛先へは、1 分に 5 通までしか送らない', async ({ request, server, logs }) => {
    const email = `${randomUUID()}@example.com`
    // 数えるのは時計の 1 分ごとなので、途中で分をまたぐと数え直しになる。どこでまたいでも、11 回の
    // うちに必ず上限を超える。
    for (let count = 0; count < 11; count += 1) {
      const response = await request.post('/api/email-verifications', { data: { email } })
      expect(response.status()).toBe(202)
    }
    await expect
      .poll(() => logs.join('\n'))
      .toContain('メールを送りませんでした（同じ宛先への回数制限）')
    expect(server.countMails(email)).toBeLessThan(11)
  })

  test('登録の途中でデータベースが失敗したら、そう伝える', async ({
    page,
    request,
    server,
    breakTable,
  }) => {
    const email = `${randomUUID()}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    await page.goto(link)
    await breakTable('user_tmp')
    await page.getByLabel('名前').fill('山田 太郎')
    await page.getByLabel('パスワード（8文字以上）').fill('correct-horse-battery-staple')
    await page.getByRole('button', { name: '登録', exact: true }).click()
    await expect(page.getByText('登録できませんでした。入力内容を確認してください。')).toBeVisible()
  })

  test('メールを送れなかったら、ログに残す', async ({ request, answers, logs }) => {
    // 応答は先に返しているので、頼んだ人には分からない。
    answers.set('resend.test/emails', {
      status: 422,
      body: { statusCode: 422, name: 'validation_error', message: 'E2E' },
    })
    const response = await request.post('/api/email-verifications', {
      data: { email: `${randomUUID()}@example.com` },
    })
    expect(response.status()).toBe(202)
    await expect.poll(() => logs.join('\n')).toContain('validation_error')
  })
})
