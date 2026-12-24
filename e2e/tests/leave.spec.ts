import { randomUUID } from 'node:crypto'

import { expect, test } from '../fixtures.ts'

test.describe('退会', () => {
  test(
    '確かめてから退会する。同じアドレスで、また登録できる',
    { tag: '@gif-leave' },
    async ({ page, request, server, user }) => {
      await page.request.post('/api/session', {
        data: { email: user.email, password: user.password },
      })
      await page.goto('/')
      await page.getByRole('button', { name: '退会', exact: true }).click()
      await expect(page.getByText('退会すると元に戻せません。退会しますか？')).toBeVisible()
      await page.getByRole('button', { name: 'キャンセル' }).click()
      await expect(page.getByText('退会すると元に戻せません。退会しますか？')).toBeHidden()

      await page.getByRole('button', { name: '退会', exact: true }).click()
      await page.getByRole('button', { name: '退会する' }).click()
      await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()

      const login = await request.post('/api/session', {
        data: { email: user.email, password: user.password },
      })
      expect(login.status()).toBe(401)

      await request.post('/api/email-verifications', { data: { email: user.email } })
      const { link } = await server.readMail(user.email)
      const registered = await request.post('/api/users', {
        data: { token: link.slice(-64), name: '戻ってきた人', password: 'brand-new-password' },
      })
      expect(registered.status()).toBe(201)
    },
  )

  test('小さい画面でも、確認のボタンまで見える', async ({ page, user }) => {
    await page.setViewportSize({ width: 376, height: 640 })
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.goto('/')
    // 端末の一覧が出ると画面が長くなり、「退会」はいちばん下になる。
    await expect(page.getByRole('list', { name: 'ログイン中の端末' })).toBeVisible()
    await page.getByRole('button', { name: '退会', exact: true }).click()
    await expect(page.getByRole('button', { name: '退会する' })).toBeInViewport({ ratio: 1 })
  })

  test('退会したら、ほかの端末のログインもすぐに終わる', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const accessToken = cookies.find((cookie) => cookie.name === '__Host-access_token')?.value
    expect((await request.delete('/api/me')).status()).toBe(204)
    // 期限の切れていないアクセストークンでも、持ち主はもういない。
    const headers = { cookie: `__Host-access_token=${accessToken}` }
    expect((await request.get('/api/me', { headers })).status()).toBe(401)
    expect((await request.post('/api/me/totp', { headers })).status()).toBe(401)
    expect(await (await request.get('/api/me/devices', { headers })).json()).toEqual([])
  })

  test('退会に失敗したら、ログインしたままにする', async ({ page, user, breakTable }) => {
    await page.request.post('/api/session', {
      data: { email: user.email, password: user.password },
    })
    await page.goto('/')
    await breakTable('user_leave')
    await page.getByRole('button', { name: '退会', exact: true }).click()
    await page.getByRole('button', { name: '退会する' }).click()
    await expect(page.getByText('退会できませんでした。もう一度お試しください。')).toBeVisible()
    await expect(page.getByRole('heading', { name: `ようこそ、${user.name} さん` })).toBeVisible()
  })
})

test.describe('日次の処理', () => {
  test('退会したユーザーと、期限の切れた行を消す', async ({
    request,
    server,
    user,
    authenticator,
    db,
  }) => {
    const userId = await db
      .prepare('SELECT userId FROM user_email WHERE email = ?')
      .bind(user.email)
      .first('userId')
    await request.post('/api/password-resets', { data: { email: user.email } })
    await server.readMail(user.email)
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    await request.post('/api/session/second-factor', {
      data: { code: authenticator.recoveryCodes[0] },
    })
    expect((await request.delete('/api/me')).status()).toBe(204)
    // 退会は、状態を移すだけ。ログインに使わない行は、まだ残っている。
    const detail = await db.prepare('SELECT 1 FROM user_detail WHERE userId = ?').bind(userId).all()
    expect(detail.results).toHaveLength(1)
    // 期限の切れた仮登録と、まだ使える仮登録。
    const expired = `${randomUUID()}@example.com`
    const fresh = `${randomUUID()}@example.com`
    for (const email of [expired, fresh]) {
      await request.post('/api/email-verifications', { data: { email } })
      await server.readMail(email)
    }
    await db
      .prepare("UPDATE user_tmp SET expiresAt = '2020-01-01T00:00:00.000+00:00' WHERE email = ?")
      .bind(expired)
      .run()

    const worker = await server.miniflare.getWorker()
    expect((await worker.scheduled({ cron: '0 18 * * *' })).outcome).toBe('ok')

    for (const [table, column] of [
      ['users', 'id'],
      ['user_leave', 'userId'],
      ['user_detail', 'userId'],
      ['user_login_hashed_password', 'userId'],
      ['user_password_reset', 'userId'],
      ['user_totp', 'userId'],
      ['user_totp_recovery_code', 'userId'],
    ] as const) {
      const left = await db.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ?`).bind(userId).all()
      expect(left.results, table).toEqual([])
    }
    const tmp = await db
      .prepare('SELECT email FROM user_tmp WHERE email IN (?, ?)')
      .bind(expired, fresh)
      .all()
    expect(tmp.results).toEqual([{ email: fresh }])
  })

  test('失敗したら、失敗として残す', async ({ server, breakTable, logs }) => {
    await breakTable('user_leave')
    const worker = await server.miniflare.getWorker()
    expect((await worker.scheduled({ cron: '0 18 * * *' })).outcome).toBe('exception')
    expect(logs.join('\n')).toContain('no such table: user_leave')
  })
})
