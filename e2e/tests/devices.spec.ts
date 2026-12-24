import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import type { IncomingMessage } from 'node:http'

import { devices } from '@playwright/test'
import { decodeJwt } from 'jose'

import { expect, test } from '../fixtures.ts'

test.describe('ログイン中の端末', () => {
  test(
    'ほかの端末を、1 台ずつ、またはまとめてログアウトさせる',
    { tag: '@gif-devices' },
    async ({ page, playwright, server, user }) => {
      // `user` は iPhone で登録した。ほかに 2 台でログインしておく。
      const refreshTokens: string[] = []
      for (const { userAgent } of [devices['Desktop Safari'], devices['Pixel 7']]) {
        const device = await playwright.request.newContext({ baseURL: server.origin, userAgent })
        await device.post('/api/session', { data: { email: user.email, password: user.password } })
        const { cookies } = await device.storageState()
        refreshTokens.push(
          cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value ?? '',
        )
        await device.dispose()
      }
      await page.request.post('/api/session', {
        data: { email: user.email, password: user.password },
      })
      await page.goto('/')

      const list = page.getByRole('list', { name: 'ログイン中の端末' }).getByRole('listitem')
      await expect(list).toHaveCount(4)
      await expect(list.filter({ hasText: 'この端末' })).toContainText('Chrome（Windows）')

      // 録画のときは、操作を 1 つ終えるたびに止まる。押す前に、一覧の最後まで見せる。
      await list.last().scrollIntoViewIfNeeded()
      await page.getByRole('button', { name: 'Safari（iOS） をログアウト' }).click()
      await expect(list).toHaveCount(3)
      await expect(list.filter({ hasText: 'Safari（iOS）' })).toHaveCount(0)

      await page.getByRole('button', { name: 'ほかの端末をすべてログアウト' }).click()
      await expect(list).toHaveCount(1)
      await expect(list).toContainText('この端末')
      await expect(page.getByRole('button', { name: 'ほかの端末をすべてログアウト' })).toBeHidden()

      // ログアウトさせた端末は、もうトークンを更新できない。この端末は、ログインしたまま。
      for (const refreshToken of refreshTokens) {
        const response = await fetch(`${server.origin}/api/me`, {
          headers: { cookie: `__Host-refresh_token=${refreshToken}` },
        })
        expect(response.status).toBe(401)
      }
      await page.reload()
      await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
    },
  )

  test('ログアウトさせた端末は、アクセストークンの期限が来ると使えなくなる', async ({
    request,
    user,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const lost = Object.fromEntries(cookies.map((cookie) => [cookie.name, cookie.value]))
    const { sid } = decodeJwt(lost['__Host-access_token'] ?? '')

    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    expect((await request.delete(`/api/me/devices/${String(sid)}`)).status()).toBe(204)
    expect((await request.get('/api/me')).status()).toBe(200)
    // アクセストークンはサーバーに控えが無く、取り消せない。5 分の期限が来るまでは使える。
    const within = await request.get('/api/me', {
      headers: { cookie: `__Host-access_token=${lost['__Host-access_token']}` },
    })
    expect(within.status()).toBe(200)
    const after = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${lost['__Host-refresh_token']}` },
    })
    expect(after.status()).toBe(401)
  })

  test('ほかの人の端末は見えず、ログアウトさせることもできない', async ({
    request,
    server,
    user,
  }) => {
    const email = `hanako-${randomUUID().slice(0, 8)}@example.com`
    await request.post('/api/email-verifications', { data: { email } })
    const { link } = await server.readMail(email)
    await request.post('/api/users', {
      data: { token: link.slice(-64), name: '佐藤 花子', password: 'correct-horse-battery-staple' },
    })
    const [other] = await (await request.get('/api/me/devices')).json()
    const { cookies } = await request.storageState()
    const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value

    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const mine = await (await request.get('/api/me/devices')).json()
    expect(mine).toHaveLength(2)
    expect(mine.map((device: { id: string }) => device.id)).not.toContain(other.id)
    // ID を知っていても、何も起きない。ほかの人の端末かどうかも、答えからは分からない。
    expect((await request.delete(`/api/me/devices/${other.id}`)).status()).toBe(204)
    expect((await request.delete('/api/me/devices')).status()).toBe(204)
    const response = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${refreshToken}` },
    })
    expect(response.status()).toBe(200)
  })

  test('形の違う ID は受け付けない', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const response = await request.delete('/api/me/devices/NOT-AN-ID')
    expect(response.status()).toBe(422)
    expect(await response.json()).toMatchObject({
      errors: [{ field: 'id', message: '端末 ID の形式が正しくありません' }],
    })
  })

  test('使うたびに日時が進み、最後に使った端末が先頭に来る', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const response = await request.get('/api/me/devices')
    expect(response.headers()['cache-control']).toBe('no-store')
    const [newer, older] = await response.json()
    expect(newer).toMatchObject({ current: true })
    expect(older).toMatchObject({ current: false, lastUsedAt: older.createdAt })

    // 先にログインした端末が、トークンを更新する。
    const [first, second] = await (
      await request.get('/api/me/devices', {
        headers: { cookie: `__Host-refresh_token=${refreshToken}` },
      })
    ).json()
    expect(first).toMatchObject({ id: older.id, createdAt: older.createdAt, current: true })
    expect(Date.parse(first.lastUsedAt)).toBeGreaterThan(Date.parse(newer.lastUsedAt))
    expect(second).toEqual({ ...newer, current: false })
  })

  for (const [name, sql] of [
    [
      '7 日使わなかった',
      "UPDATE user_refresh_token SET expiresAt = '2020-01-01T00:00:00.000+00:00' WHERE familyId = ?",
    ],
    [
      'ログインから 30 日たった',
      "UPDATE user_refresh_token_family SET expiresAt = '2020-01-01T00:00:00.000+00:00' WHERE id = ?",
    ],
  ] as const) {
    test(`${name}端末は、一覧に出さない`, async ({ request, user, db }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      const [, registered] = await (await request.get('/api/me/devices')).json()
      expect(registered).toMatchObject({ name: 'Safari（iOS）' })
      await db.prepare(sql).bind(registered.id).run()
      expect(await (await request.get('/api/me/devices')).json()).toMatchObject([{ current: true }])
    })
  }
})

test.describe('端末の名前', () => {
  test('ログインしたときの User-Agent から作る', async ({ request, user }) => {
    for (const [userAgent, name] of [
      [devices['Desktop Edge'].userAgent, 'Microsoft Edge（Windows）'],
      [devices['Pixel 7'].userAgent, 'Chrome（Android）'],
      // OS を名乗らない。
      ['Googlebot/2.1 (+http://www.google.com/bot.html)', 'Googlebot'],
      ['curl/8.5.0', '不明な端末'],
      ['', '不明な端末'],
    ] as const) {
      await request.post('/api/session', {
        data: { email: user.email, password: user.password },
        headers: { 'user-agent': userAgent },
      })
      const [current] = await (await request.get('/api/me/devices')).json()
      expect(current).toMatchObject({ name, current: true })
    }
  })

  test('User-Agent が無くても、長すぎても、ログインは断らない', async ({
    request,
    server,
    user,
    db,
  }) => {
    // Playwright も fetch も User-Agent を付けるので、ここだけ Node.js から直接送る。
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      httpRequest(
        `${server.origin}/api/session`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        resolve,
      )
        .on('error', reject)
        .end(JSON.stringify({ email: user.email, password: user.password }))
    })
    expect(response.statusCode).toBe(201)
    const cookie = response.headers['set-cookie']?.map((value) => value.split(';')[0]).join('; ')
    const [current] = await (
      await request.get('/api/me/devices', { headers: { cookie: cookie ?? '' } })
    ).json()
    expect(current).toMatchObject({ name: '不明な端末', current: true })

    await request.post('/api/session', {
      data: { email: user.email, password: user.password },
      headers: { 'user-agent': 'a'.repeat(1000) },
    })
    const [{ id }] = await (await request.get('/api/me/devices')).json()
    const stored = await db
      .prepare('SELECT userAgent FROM user_refresh_token_family WHERE id = ?')
      .bind(id)
      .first('userAgent')
    expect(stored).toBe('a'.repeat(512))
  })
})

test.describe('端末の画面の失敗', () => {
  test('一覧を読めなくても、アカウントの画面は使える', async ({ page, user, breakTable }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await breakTable('user_refresh_token_family')
    // 失敗したら 3 回まで、間を空けて試し直す。時計を進めて待つ。
    await page.clock.install()
    await page.goto('/')
    await expect(page.getByText('読み込み中…')).toBeVisible()
    await expect(async () => {
      await page.clock.fastForward(5000)
      await expect(
        page.getByText(
          '端末の一覧を読み込めませんでした。しばらくしてから再読み込みしてください。',
        ),
      ).toBeVisible({ timeout: 100 })
    }).toPass()
    await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
  })

  for (const button of ['Safari（iOS） をログアウト', 'ほかの端末をすべてログアウト']) {
    test(`「${button}」に失敗したら、一覧に残す`, async ({ page, user, breakTable }) => {
      await page.request.post('/api/session', {
        data: { email: user.email, password: user.password },
      })
      await page.goto('/')
      const list = page.getByRole('list', { name: 'ログイン中の端末' }).getByRole('listitem')
      await expect(list).toHaveCount(2)
      await breakTable('user_refresh_token_family')
      await page.getByRole('button', { name: button }).click()
      await expect(
        page.getByText('端末をログアウトできませんでした。もう一度お試しください。'),
      ).toBeVisible()
      await expect(list).toHaveCount(2)
    })
  }
})
