import {
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  generateKeyPair,
  importJWK,
  jwtVerify,
  SignJWT,
} from 'jose'

import { expect, test } from '../fixtures.ts'

test.describe('アクセストークン', () => {
  test('アクセストークンは 5 分だけ有効で、持ち主と端末の ID のほかは何も持たない', async ({
    request,
    user,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const accessToken = cookies.find((cookie) => cookie.name === '__Host-access_token')?.value ?? ''

    // 公開鍵だけで検証できる。
    const jwks = await (await request.get('/api/.well-known/jwks.json')).json()
    const { payload, protectedHeader } = await jwtVerify(accessToken, createLocalJWKSet(jwks))
    expect(protectedHeader).toEqual({ alg: 'EdDSA', typ: 'at+jwt', kid: 'current' })
    expect(Object.keys(payload).toSorted()).toEqual(['aud', 'exp', 'iat', 'iss', 'sid', 'sub'])
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(60 * 5)
    expect(payload.sub).toBe((await (await request.get('/api/me')).json()).id)
    const [current] = await (await request.get('/api/me/devices')).json()
    expect(current).toMatchObject({ id: payload['sid'], current: true })
  })

  test('公開鍵の一覧に、秘密の部分は入れない', async ({ request, server }) => {
    // 環境変数には、間違えて秘密の部分（`d`）まで貼ってある。
    const configured = JSON.parse(server.env['JWT_PUBLIC_KEYS'] ?? '')
    expect(configured.keys[1]).toHaveProperty('d')
    const jwks = await (await request.get('/api/.well-known/jwks.json')).json()
    expect(jwks.keys.map((key: object) => Object.keys(key).toSorted())).toEqual([
      ['alg', 'crv', 'kid', 'kty', 'use', 'x'],
      ['alg', 'crv', 'kid', 'kty', 'use', 'x'],
    ])
  })

  test('鍵を入れ替えても、前の鍵で署名したトークンは期限まで通る', async ({
    request,
    server,
    user,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const accessToken = cookies.find((cookie) => cookie.name === '__Host-access_token')?.value ?? ''
    const [, retiredKey] = JSON.parse(server.env['JWT_PUBLIC_KEYS'] ?? '').keys
    const old = await new SignJWT(decodeJwt(accessToken))
      .setProtectedHeader({ alg: 'EdDSA', typ: 'at+jwt', kid: retiredKey.kid })
      .sign(await importJWK({ ...retiredKey, use: undefined }))
    const response = await request.get('/api/me', {
      headers: { cookie: `__Host-access_token=${old}` },
    })
    expect(response.status()).toBe(200)
  })

  test('検証を通らないアクセストークンでは、誰のログインにもならない', async ({
    request,
    server,
    user,
    authenticator: { recoveryCodes },
    logs,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const [secondFactorCookie] = (await request.storageState()).cookies
    await request.post('/api/session/second-factor', { data: { code: recoveryCodes[0] } })
    const { cookies } = await request.storageState()
    const accessToken = cookies.find((cookie) => cookie.name === '__Host-access_token')?.value ?? ''
    const refreshToken =
      cookies.find((cookie) => cookie.name === '__Host-refresh_token')?.value ?? ''
    const claims = decodeJwt(accessToken)
    const { exp: _exp, ...claimsWithoutExpiry } = claims
    const { sid: _sid, ...claimsWithoutDevice } = claims
    const header = { alg: 'EdDSA', ...decodeProtectedHeader(accessToken) }
    const [encodedHeader = '', encodedClaims = '', signature = ''] = accessToken.split('.')
    const key = await importJWK(JSON.parse(server.env['JWT_PRIVATE_KEY'] ?? ''))
    const publicKey = JSON.parse(server.env['JWT_PUBLIC_KEYS'] ?? '').keys[0].x
    const { privateKey: otherKey } = await generateKeyPair('EdDSA')

    // 期限切れは普通に起こるので、ログに残さない。
    const expired = await new SignJWT({ ...claims, exp: 1 }).setProtectedHeader(header).sign(key)
    const late = await request.get('/api/me', {
      headers: { cookie: `__Host-access_token=${expired}` },
    })
    expect(late.status()).toBe(401)
    expect(logs).toEqual([])

    for (const [name, token] of [
      ['JWT ではない', 'not-a-jwt'],
      [
        '中身を書き換えた',
        [
          encodedHeader,
          Buffer.from(JSON.stringify({ ...claims, sub: 'someoneelse' })).toString('base64url'),
          signature,
        ].join('.'),
      ],
      [
        '署名が無い（alg: none）',
        [
          Buffer.from(JSON.stringify({ ...header, alg: 'none' })).toString('base64url'),
          encodedClaims,
          '',
        ].join('.'),
      ],
      // 公開鍵は誰でも読める。それを共通鍵に見立てた署名を、通してはいけない。
      [
        '公開鍵を共通鍵にして署名した（HS256）',
        await new SignJWT(claims)
          .setProtectedHeader({ ...header, alg: 'HS256' })
          .sign(Buffer.from(publicKey, 'base64url')),
      ],
      ['別の鍵で署名した', await new SignJWT(claims).setProtectedHeader(header).sign(otherKey)],
      [
        '鍵の ID を知らない',
        await new SignJWT(claims).setProtectedHeader({ ...header, kid: 'unknown' }).sign(key),
      ],
      [
        '発行者が違う',
        await new SignJWT({ ...claims, iss: 'https://evil.example' })
          .setProtectedHeader(header)
          .sign(key),
      ],
      [
        '宛先が違う',
        await new SignJWT({ ...claims, aud: 'another-api' }).setProtectedHeader(header).sign(key),
      ],
      ['期限が無い', await new SignJWT(claimsWithoutExpiry).setProtectedHeader(header).sign(key)],
      [
        'ユーザーの ID の形が違う',
        await new SignJWT({ ...claims, sub: 'no-one' }).setProtectedHeader(header).sign(key),
      ],
      [
        '端末の ID が無い',
        await new SignJWT(claimsWithoutDevice).setProtectedHeader(header).sign(key),
      ],
      // どちらもこのサーバーが署名しているが、用途が違う。
      ['リフレッシュトークン', refreshToken],
      ['2 段階目のトークン', secondFactorCookie?.value ?? ''],
    ] as const) {
      await test.step(name, async () => {
        logs.splice(0)
        const response = await request.get('/api/me', {
          headers: { cookie: `__Host-access_token=${token}` },
        })
        expect(response.status()).toBe(401)
        expect(logs.join('\n')).toContain('不正なアクセストークン')
      })
    }
  })

  test('写し取ったアクセストークンは、ログアウトしても期限まで使える。退会すれば使えない', async ({
    request,
    user,
  }) => {
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const { cookies } = await request.storageState()
    const accessToken = cookies.find((cookie) => cookie.name === '__Host-access_token')?.value ?? ''
    const headers = { cookie: `__Host-access_token=${accessToken}` }
    // サーバーに控えが無く、取り消せない。だから 5 分と短くしてある。
    expect((await request.delete('/api/session')).status()).toBe(204)
    expect((await request.get('/api/me', { headers })).status()).toBe(200)
    expect((await request.delete('/api/me', { headers })).status()).toBe(204)
    expect((await request.get('/api/me', { headers })).status()).toBe(401)
  })

  test('公開すると決めた操作のほかは、どれもログインが要る', async ({ request }) => {
    for (const [method, path] of [
      ['GET', '/api/me'],
      ['DELETE', '/api/me'],
      ['GET', '/api/me/devices'],
      ['DELETE', '/api/me/devices'],
      ['DELETE', '/api/me/devices/rf9a2b3c4d5e6f7g8h9i0j1k'],
      ['POST', '/api/me/totp'],
      ['PUT', '/api/me/totp'],
      ['DELETE', '/api/me/totp'],
      // これから足す操作も、公開すると決めるまでは守られる。
      ['GET', '/api/not-yet'],
    ] as const) {
      const response = await request.fetch(path, { method })
      expect(response.status(), `${method} ${path}`).toBe(401)
      expect(response.headers()['content-type']).toBe('application/problem+json')
    }
  })
})
