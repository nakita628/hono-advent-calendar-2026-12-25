import { decodeJwt, decodeProtectedHeader, generateKeyPair, importJWK, SignJWT } from 'jose'

import { expect, test } from '../fixtures.ts'

test.describe('ログインの続き方', () => {
  test('ログインしていなければ、401 を返す', async ({ request }) => {
    const response = await request.get('/api/me')
    expect(response.status()).toBe(401)
    expect(await response.json()).toMatchObject({ title: 'Unauthorized', instance: '/api/me' })
  })

  test('アクセストークンが切れても、ログインは続く', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    // 5 分たつと、アクセストークンの Cookie はブラウザから消える。
    const response = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${refreshToken}` },
    })
    expect(response.status()).toBe(200)
    // どちらのトークンも、新しいものに置き換わる。
    const renewed = response.headers()['set-cookie'] ?? ''
    expect(renewed).toContain('__Host-access_token=')
    expect(renewed).toContain('__Host-refresh_token=')
    expect(renewed).not.toContain(refreshToken)
  })

  test('置き換えた直後なら、前のリフレッシュトークンでも通る', async ({ request, user }) => {
    // 新しいトークンの応答が届く前に送ったリクエストは、まだ前のトークンを持っている。
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const previous = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    const ids: unknown[] = []
    for (const _ of ['置き換える', '遅れて届く']) {
      const response = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${previous}` },
      })
      expect(response.status()).toBe(200)
      const renewed = (await request.storageState()).cookies.find(
        (cookie) => cookie.name === '__Host-refresh_token',
      )
      ids.push(decodeJwt(renewed?.value ?? '').jti)
    }
    // 2 つ目のリクエストは、新しいトークンを増やさず、1 つ目と同じものを受け取る。
    expect(ids[0]).toBe(ids[1])
    expect(ids[0]).not.toBe(decodeJwt(previous ?? '').jti)
  })

  test('同時に送ったリクエストは、どれも同じログインを続ける', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    // どのリクエストも、同じリフレッシュトークンを持っている。置き換えるのは最初の 1 つだけ。
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request.get('/api/me', { headers: { cookie: `__Host-refresh_token=${refreshToken}` } }),
      ),
    )
    expect(responses.map((response) => response.status())).toEqual([200, 200, 200, 200, 200])
  })

  test('置き換えたリフレッシュトークンがまた来たら、ログインを終わらせる', async ({
    request,
    user,
    db,
    logs,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const otherDevice = (await request.storageState()).cookies.find(
      (cookie) => cookie.name === '__Host-refresh_token',
    )?.value
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const stolen = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    await request.get('/api/me', { headers: { cookie: `__Host-refresh_token=${stolen}` } })
    const renewed = (await request.storageState()).cookies.find(
      (cookie) => cookie.name === '__Host-refresh_token',
    )?.value
    expect(renewed).not.toBe(stolen)

    // 同時に送ったリクエストのための猶予（30 秒）を過ぎた。
    await db
      .prepare(
        "UPDATE user_refresh_token SET createdAt = '2020-01-01T00:00:00.000+00:00' WHERE previousTokenId = ?",
      )
      .bind(decodeJwt(stolen ?? '').jti)
      .run()
    const replayed = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${stolen}` },
    })
    expect(replayed.status()).toBe(401)
    expect(logs.join('\n')).toContain('リフレッシュトークンの再利用を検知')

    // 盗んだ人も持ち主も、ログインし直すことになる。ほかの端末のログインは続く。
    const owner = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${renewed}` },
    })
    expect(owner.status()).toBe(401)
    const other = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${otherDevice}` },
    })
    expect(other.status()).toBe(200)
  })

  test('2 つ前のリフレッシュトークンでも、ログインを終わらせる', async ({
    request,
    user,
    logs,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const stolen = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    for (const _ of ['1 回目の更新', '2 回目の更新']) {
      const current = (await request.storageState()).cookies.find(
        (cookie) => cookie.name === '__Host-refresh_token',
      )?.value
      const response = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${current}` },
      })
      expect(response.status()).toBe(200)
    }
    const replayed = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${stolen}` },
    })
    expect(replayed.status()).toBe(401)
    expect(logs.join('\n')).toContain('リフレッシュトークンの再利用を検知')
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
    test(`${name}ら、ログインし直す`, async ({ request, user, db }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      const { cookies } = await request.storageState()
      const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
      await db
        .prepare(sql)
        .bind(decodeJwt(refreshToken ?? '')['sid'])
        .run()
      const response = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${refreshToken}` },
      })
      expect(response.status()).toBe(401)
    })
  }

  test('期限の切れたリフレッシュトークンと、偽物のリフレッシュトークンは通らない', async ({
    request,
    server,
    user,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const refreshToken =
      cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value ?? ''
    const claims = decodeJwt(refreshToken)
    const header = { alg: 'EdDSA', ...decodeProtectedHeader(refreshToken) }
    const key = await importJWK(JSON.parse(server.env['JWT_PRIVATE_KEY'] ?? ''))
    const { privateKey: otherKey } = await generateKeyPair('EdDSA')
    for (const token of [
      await new SignJWT({ ...claims, exp: 1 }).setProtectedHeader(header).sign(key),
      await new SignJWT({ ...claims, sid: 'no-login' }).setProtectedHeader(header).sign(key),
      await new SignJWT(claims).setProtectedHeader(header).sign(otherKey),
    ]) {
      const response = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${token}` },
      })
      expect(response.status()).toBe(401)
    }
  })

  test('ログアウトした後のリフレッシュトークンは通らない', async ({ request, user }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
    expect((await request.delete('/api/session')).status()).toBe(204)
    const response = await request.get('/api/me', {
      headers: { cookie: `__Host-refresh_token=${refreshToken}` },
    })
    expect(response.status()).toBe(401)
  })

  test('終わらせるログインが無くても、ログアウトできる', async ({ request }) => {
    expect((await request.delete('/api/session')).status()).toBe(204)
    const response = await request.delete('/api/session', {
      headers: { cookie: '__Host-refresh_token=broken' },
    })
    expect(response.status()).toBe(204)
  })

  for (const [name, raise] of [
    ['同時にログアウトした', "ABORT, 'FOREIGN KEY constraint failed'"],
    ['置き換えが残らなかった', 'IGNORE'],
  ] as const) {
    test(`トークンの更新と${name}ら、ログインし直す`, async ({ request, user, interceptWrite }) => {
      await request.post('/api/session', { data: { email: user.email, password: user.password } })
      const { cookies } = await request.storageState()
      const refreshToken = cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value
      await interceptWrite('INSERT', 'user_refresh_token', raise)
      const response = await request.get('/api/me', {
        headers: { cookie: `__Host-refresh_token=${refreshToken}` },
      })
      expect(response.status()).toBe(401)
    })
  }
})
