import { createHash, randomInt, randomUUID } from 'node:crypto'

import { Secret, TOTP } from 'otpauth'

import { expect, test } from '../fixtures.ts'

// GitHub と Google は、応答の形が違うだけで、同じ流れをたどる。
const providers = [
  {
    name: 'GitHub',
    path: 'github',
    tokenUrl: 'github.com/login/oauth/access_token',
    // アカウントの情報を返す URL と、その応答
    account: (user: { id: number; name: string | null; email: string; verified: boolean }) => ({
      'api.github.com/user': { id: user.id, login: 'taro', name: user.name },
      'api.github.com/user/emails': [
        { email: 'sub@example.com', primary: false, verified: true },
        { email: user.email, primary: true, verified: user.verified },
      ],
    }),
    // 名前を設定していないアカウントの呼び名
    fallbackName: 'taro',
  },
  {
    name: 'Google',
    path: 'google',
    tokenUrl: 'oauth2.googleapis.com/token',
    account: (user: { id: number; name: string | null; email: string; verified: boolean }) => ({
      'openidconnect.googleapis.com/v1/userinfo': {
        sub: String(user.id),
        name: user.name ?? undefined,
        email: user.email,
        email_verified: user.verified,
      },
    }),
    fallbackName: 'Google ユーザー',
  },
] as const

for (const provider of providers) {
  test.describe(provider.name, () => {
    test(
      '初めてのログインで登録し、次からは同じアカウントに入る',
      {
        tag: `@gif-${provider.path}`,
      },
      async ({ page, context, answers, db }) => {
        const email = `taro-${randomUUID().slice(0, 8)}@example.com`
        const account = { id: randomInt(1e9), name: '山田 太郎', email, verified: true }
        for (const [url, body] of Object.entries(provider.account(account))) {
          answers.set(url, { status: 200, body })
        }
        for (const visit of ['初回', '2 回目']) {
          await test.step(visit, async () => {
            await page.goto('/')
            await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
            await page.getByRole('link', { name: '認可する' }).click()
            await expect(
              page.getByRole('heading', { name: 'ようこそ、山田 太郎 さん' }),
            ).toBeVisible()
            await expect(page.getByText(email)).toBeVisible()
            await expect(page.getByRole('listitem').filter({ hasText: 'この端末' })).toContainText(
              'Chrome（Windows）',
            )
            await context.clearCookies()
          })
        }
        const users = await db
          .prepare('SELECT userId FROM user_email WHERE email = ?')
          .bind(email)
          .all()
        expect(users.results).toHaveLength(1)
        // パスワードは決めていないので、パスワードではログインできない。
        const byPassword = await page.request.post('/api/session', {
          data: { email, password: 'correct-horse-battery-staple' },
        })
        expect(byPassword.status()).toBe(401)
      },
    )

    test('名前の無いアカウントでも登録できる', async ({ page, answers }) => {
      const email = `${randomUUID()}@example.com`
      const account = { id: randomInt(1e9), name: null, email, verified: true }
      for (const [url, body] of Object.entries(provider.account(account))) {
        answers.set(url, { status: 200, body })
      }
      await page.goto('/')
      await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
      await page.getByRole('link', { name: '認可する' }).click()
      await expect(
        page.getByRole('heading', { name: `ようこそ、${provider.fallbackName} さん` }),
      ).toBeVisible()
    })

    test('確認していないアドレスのアカウントでは登録できない', async ({ page, answers }) => {
      const email = `${randomUUID()}@example.com`
      const account = { id: randomInt(1e9), name: '山田 太郎', email, verified: false }
      for (const [url, body] of Object.entries(provider.account(account))) {
        answers.set(url, { status: 200, body })
      }
      await page.goto('/')
      await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
      await page.getByRole('link', { name: '認可する' }).click()
      await expect(page.getByText('外部アカウントでログインできませんでした。')).toBeVisible()
    })

    test('パスワードで登録済みのアドレスとは、勝手に結び付けない', async ({
      page,
      user,
      answers,
    }) => {
      const account = { id: randomInt(1e9), name: '別の人', email: user.email, verified: true }
      for (const [url, body] of Object.entries(provider.account(account))) {
        answers.set(url, { status: 200, body })
      }
      await page.goto('/')
      await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
      await page.getByRole('link', { name: '認可する' }).click()
      await expect(page.getByText('外部アカウントでログインできませんでした。')).toBeVisible()
    })

    test('2 段階認証を有効にしたら、認証アプリのコードも求める', async ({ page, answers, db }) => {
      const email = `${randomUUID()}@example.com`
      const account = { id: randomInt(1e9), name: '山田 太郎', email, verified: true }
      for (const [url, body] of Object.entries(provider.account(account))) {
        answers.set(url, { status: 200, body })
      }
      await page.goto('/')
      await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
      await page.getByRole('link', { name: '認可する' }).click()
      await page.getByRole('button', { name: '設定する' }).click()
      const secret = await page.getByLabel('セットアップキー').innerText()
      const totp = new TOTP({ secret: Secret.fromBase32(secret) })
      await page.getByLabel('認証アプリに表示された 6 桁のコード').fill(totp.generate())
      await page.getByRole('button', { name: '有効にする' }).click()
      await page.getByRole('button', { name: 'コードを保管しました' }).click()
      await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
      await db.prepare('DELETE FROM user_totp_use').run()

      await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
      await page.getByRole('link', { name: '認可する' }).click()
      await expect(page).toHaveURL('/second-factor')
      await page.getByLabel('コード').fill(totp.generate())
      await page.getByRole('button', { name: '確認' }).click()
      await expect(page.getByRole('heading', { name: 'ようこそ、山田 太郎 さん' })).toBeVisible()
    })

    test('認可をやめたら、ログイン画面に戻る', async ({ page }) => {
      await page.goto('/')
      await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
      await page.getByRole('link', { name: 'やめる' }).click()
      await expect(page.getByText('外部アカウントでログインできませんでした。')).toBeVisible()
      await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
    })

    test('始めたことは、ブラウザの 10 分だけの Cookie が覚えておく', async ({ request }) => {
      const started = await request.get(`/api/oauth/${provider.path}`, { maxRedirects: 0 })
      expect(started.status()).toBe(302)
      const cookies = started
        .headersArray()
        .filter((header) => header.name.toLowerCase() === 'set-cookie')
        .map((header) => header.value)
      const [state, verifier] = ['state', 'verifier'].map((name) => {
        const cookie = cookies.find((value) => value.startsWith(`__Host-oauth_${name}=`)) ?? ''
        // 別のサイト（認可の画面）から戻ってくるときに要るので、`Strict` ではなく `Lax`。
        expect(cookie).toMatch(/; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/u)
        return /=([^;]+)/u.exec(cookie)?.[1] ?? ''
      })
      // 送るのは verifier のハッシュだけ。URL を見られても、コードは引き換えられない。
      const location = started.headers()['location'] ?? ''
      const { searchParams } = new URL(location)
      expect(searchParams.get('state')).toBe(state)
      expect(searchParams.get('code_challenge_method')).toBe('S256')
      expect(searchParams.get('code_challenge')).toBe(
        createHash('sha256')
          .update(verifier ?? '')
          .digest('base64url'),
      )
      expect(location).not.toContain(verifier)
    })

    test('このブラウザが始めていないコールバックは通さない', async ({ request, server }) => {
      // 攻撃者が自分のアカウントで認可したコールバックの URL を、踏ませようとしている。
      server.grants.set('attackers-code', { challenge: '', redirectUri: '' })
      for (const step of ['始めていない', '別に始めている'] as const) {
        await test.step(step, async () => {
          if (step === '別に始めている') {
            await request.get(`/api/oauth/${provider.path}`, { maxRedirects: 0 })
          }
          const response = await request.get(`/api/oauth/${provider.path}/callback`, {
            params: { code: 'attackers-code', state: 'attackers-state' },
            maxRedirects: 0,
          })
          expect(response.status()).toBe(302)
          expect(response.headers()['location']).toBe('/?error=oauth')
          // コードを引き換えてもいないし、始めたときの Cookie も残さない。
          expect(server.grants.has('attackers-code')).toBe(true)
          expect((await request.storageState()).cookies).toEqual([])
        })
      }
    })

    test('退会した後に同じアカウントでログインすると、新しく登録する', async ({
      page,
      answers,
      server,
    }) => {
      const email = `${randomUUID()}@example.com`
      const account = { id: randomInt(1e9), name: '山田 太郎', email, verified: true }
      for (const [url, body] of Object.entries(provider.account(account))) {
        answers.set(url, { status: 200, body })
      }
      const ids: unknown[] = []
      for (const _ of ['初めて', '退会した後']) {
        await page.goto('/')
        await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
        await page.getByRole('link', { name: '認可する' }).click()
        await expect(page.getByRole('heading', { name: 'ようこそ、山田 太郎 さん' })).toBeVisible()
        ids.push((await (await page.request.get('/api/me')).json()).id)
        const left = await page.request.delete('/api/me', { headers: { origin: server.origin } })
        expect(left.status()).toBe(204)
      }
      expect(ids[0]).not.toBe(ids[1])
    })

    // 応答がおかしいとき（エラー、読めない本文）と、応答が無いとき。どの段階で起きても同じ画面に戻る。
    for (const [step, url] of [
      ['トークンの引き換え', provider.tokenUrl],
      ...Object.keys(
        provider.account({ id: 0, name: null, email: 'a@example.com', verified: true }),
      ).map((account) => ['アカウントの読み取り', account] as const),
    ] as const) {
      for (const [failure, answer] of [
        ['エラーを返した', { status: 403, body: { message: 'E2E' } }],
        ['読めない本文を返した', { status: 200, body: '<html>' }],
        ['応答しなかった', 'disconnect'],
      ] as const) {
        test(`${step}（${url}）で ${provider.name} が${failure}`, async ({
          page,
          answers,
          logs,
        }) => {
          const account = {
            id: randomInt(1e9),
            name: '山田 太郎',
            email: `${randomUUID()}@example.com`,
            verified: true,
          }
          for (const [accountUrl, body] of Object.entries(provider.account(account))) {
            answers.set(accountUrl, { status: 200, body })
          }
          answers.set(url, answer)
          await page.goto('/')
          await page.getByRole('link', { name: `${provider.name} でログイン` }).click()
          await page.getByRole('link', { name: '認可する' }).click()
          await expect(page.getByText('外部アカウントでログインできませんでした。')).toBeVisible()
          expect(logs.join('\n')).toContain(`${provider.path} エラー`)
        })
      }
    }

    test('コールバックが同時に 2 つ届いても、登録するのは 1 人だけ', async ({
      server,
      playwright,
      answers,
      db,
    }) => {
      const email = `${randomUUID()}@example.com`
      const account = { id: randomInt(1e9), name: '山田 太郎', email, verified: true }
      for (const [url, body] of Object.entries(provider.account(account))) {
        answers.set(url, { status: 200, body })
      }
      const locations = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const request = await playwright.request.newContext({ baseURL: server.origin })
          const started = await request.get(`/api/oauth/${provider.path}`, { maxRedirects: 0 })
          const { searchParams } = new URL(started.headers()['location'] ?? '')
          const code = randomUUID()
          server.grants.set(code, {
            challenge: searchParams.get('code_challenge') ?? '',
            redirectUri: searchParams.get('redirect_uri') ?? '',
          })
          const callback = await request.get(`/api/oauth/${provider.path}/callback`, {
            params: { code, state: searchParams.get('state') ?? '' },
            maxRedirects: 0,
          })
          await request.dispose()
          return callback.headers()['location']
        }),
      )
      expect(locations).toEqual(['/', '/', '/', '/'])
      const users = await db
        .prepare('SELECT userId FROM user_email WHERE email = ?')
        .bind(email)
        .all()
      expect(users.results).toHaveLength(1)
    })
  })
}
