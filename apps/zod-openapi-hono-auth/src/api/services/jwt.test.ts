import { createId } from '@paralleldrive/cuid2'
import { readJwtHeader, readJwtPayload, signTestJwt } from '@test/jwt'
import { importJWK, SignJWT } from 'jose'
import { describe, expect, test, vi } from 'vite-plus/test'

import { InvalidTokenError } from '@/api/errors'
import { env } from '@/data'

import {
  readJwks,
  signAccessToken,
  signRefreshToken,
  signSecondFactorToken,
  verifyAccessToken,
  verifyRefreshToken,
  verifySecondFactorToken,
} from './jwt'

const NOW = new Date('2026-12-01T00:00:00.000Z')
const ISSUED_AT = NOW.getTime() / 1000

const accessClaims = {
  iss: 'zod-openapi-hono-auth',
  aud: 'zod-openapi-hono-auth-api',
  sub: createId(),
  sid: createId(),
  iat: ISSUED_AT,
  exp: ISSUED_AT + 300,
}

const refreshClaims = {
  iss: 'zod-openapi-hono-auth',
  aud: 'zod-openapi-hono-auth-refresh',
  sub: createId(),
  sid: createId(),
  jti: createId(),
  iat: ISSUED_AT,
  exp: ISSUED_AT + 600,
}

const secondFactorClaims = {
  iss: 'zod-openapi-hono-auth',
  aud: 'zod-openapi-hono-auth-second-factor',
  sub: createId(),
  iat: ISSUED_AT,
  exp: ISSUED_AT + 600,
}

/** 時計を NOW で止め、`iat` と `exp` が決まった値になるようにする。 */
function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
}

/** 検証が失敗した理由。`expired` か `invalid`、別のエラーならそのエラー自体。 */
async function readFailure(verification: Promise<unknown>) {
  const error = await verification.then(
    () => undefined,
    (caught: unknown) => caught,
  )
  return error instanceof InvalidTokenError ? error.reason : error
}

describe('signAccessToken', () => {
  test('EdDSA で署名し、鍵（kid）を示し、アクセストークンの印（typ）を付ける', async () => {
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    expect(readJwtHeader(token)).toStrictEqual({
      alg: 'EdDSA',
      typ: 'at+jwt',
      kid: env.JWT_PRIVATE_KEY.kid,
    })
  })

  test('クレームは iss・aud・sub・sid・iat・exp（5 分後）だけ', async () => {
    freezeTime()
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    expect(readJwtPayload(token)).toStrictEqual(accessClaims)
  })
})

describe('verifyAccessToken', () => {
  test('この API が署名したトークンから、ユーザーと端末の ID が得られる', async () => {
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    await expect(verifyAccessToken({ token })).resolves.toStrictEqual({
      userId: accessClaims.sub,
      deviceId: accessClaims.sid,
    })
  })

  test('トークンは期限の 1 秒前まで通る', async () => {
    freezeTime()
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    vi.setSystemTime(NOW.getTime() + 299_000)
    await expect(verifyAccessToken({ token })).resolves.toStrictEqual({
      userId: accessClaims.sub,
      deviceId: accessClaims.sid,
    })
    vi.setSystemTime(NOW.getTime() + 301_000)
    expect(await readFailure(verifyAccessToken({ token }))).toBe('expired')
  })

  test('JWT でない文字列は invalid', async () => {
    expect(await readFailure(verifyAccessToken({ token: 'not-a-jwt' }))).toBe('invalid')
  })

  test('ペイロードを書き換えたトークンは invalid', async () => {
    freezeTime()
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    const [header, , signature] = token.split('.')
    const payload = new TextEncoder()
      .encode(JSON.stringify({ ...accessClaims, sub: createId() }))
      .toBase64({ alphabet: 'base64url', omitPadding: true })
    expect(
      await readFailure(verifyAccessToken({ token: `${header}.${payload}.${signature}` })),
    ).toBe('invalid')
  })

  test('偽造したトークンは、exp を過ぎていても expired ではなく invalid（署名を先に確かめる）', async () => {
    freezeTime()
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    vi.setSystemTime(NOW.getTime() + 301_000)
    expect(await readFailure(verifyAccessToken({ token: `${token.slice(0, -4)}AAAA` }))).toBe(
      'invalid',
    )
  })

  test('署名の無いトークン（alg: none）は invalid', async () => {
    freezeTime()
    const encode = (part: object) =>
      new TextEncoder()
        .encode(JSON.stringify(part))
        .toBase64({ alphabet: 'base64url', omitPadding: true })
    const header = encode({ alg: 'none', typ: 'at+jwt', kid: env.JWT_PRIVATE_KEY.kid })
    const token = `${header}.${encode(accessClaims)}.`
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test('公開鍵を HMAC の秘密にして署名したトークン（alg のすり替え）は invalid', async () => {
    freezeTime()
    const token = await new SignJWT(accessClaims)
      .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt', kid: env.JWT_PRIVATE_KEY.kid })
      .sign(new TextEncoder().encode(env.JWT_PRIVATE_KEY.x))
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test('別の鍵で署名したトークンは、本物の kid を付けても invalid', async () => {
    freezeTime()
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
    const token = await new SignJWT(accessClaims)
      .setProtectedHeader({ alg: 'EdDSA', typ: 'at+jwt', kid: env.JWT_PRIVATE_KEY.kid })
      .sign(pair.privateKey)
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test('正しく署名されていても、知らない kid のトークンは invalid', async () => {
    freezeTime()
    const { kty, crv, x, d } = env.JWT_PRIVATE_KEY
    const token = await new SignJWT(accessClaims)
      .setProtectedHeader({ alg: 'EdDSA', typ: 'at+jwt', kid: 'unknown' })
      .sign(await importJWK({ kty, crv, x, d }, 'EdDSA'))
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test('正しく署名されていても、exp の無いトークンは invalid（期限が切れなくなるため）', async () => {
    freezeTime()
    const { exp: _exp, ...claims } = accessClaims
    const token = await signTestJwt({ typ: 'at+jwt', claims })
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test('正しく署名されていても、sid の無いトークンは invalid（どの端末か分からない）', async () => {
    freezeTime()
    const { sid: _sid, ...claims } = accessClaims
    const token = await signTestJwt({ typ: 'at+jwt', claims })
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test('リフレッシュトークンはアクセストークンとして通らない', async () => {
    freezeTime()
    const token = await signTestJwt({ typ: 'rt+jwt', claims: refreshClaims })
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })

  test.each([
    ['別の iss', { ...accessClaims, iss: 'someone-else' }, 'at+jwt'],
    ['別の aud', { ...accessClaims, aud: 'zod-openapi-hono-auth-refresh' }, 'at+jwt'],
    ['別の typ', accessClaims, 'JWT'],
    ['ユーザー ID でない sub', { ...accessClaims, sub: 'NOT A CUID' }, 'at+jwt'],
  ])('正しく署名されていても、%s のトークンは invalid', async (_name, claims, typ) => {
    freezeTime()
    const token = await signTestJwt({ typ, claims })
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
  })
})

describe('signRefreshToken', () => {
  const row = {
    userId: refreshClaims.sub,
    familyId: refreshClaims.sid,
    tokenId: refreshClaims.jti,
    issuedAt: NOW,
    expiresAt: new Date(NOW.getTime() + 600_000),
  }

  test('リフレッシュトークンの印（typ）を付け、ログイン（sid）と行（jti）を示す', async () => {
    const token = await signRefreshToken(row)
    expect(readJwtHeader(token)).toStrictEqual({
      alg: 'EdDSA',
      typ: 'rt+jwt',
      kid: env.JWT_PRIVATE_KEY.kid,
    })
    expect(readJwtPayload(token)).toStrictEqual(refreshClaims)
  })

  test('iat と exp は行から取る: 同じ行にもう一度署名すると同じトークンになる', async () => {
    await expect(signRefreshToken(row)).resolves.toBe(await signRefreshToken(row))
  })
})

describe('verifyRefreshToken', () => {
  test('この API が署名したトークンからユーザー・ログイン・トークンが得られる', async () => {
    freezeTime()
    const token = await signTestJwt({ typ: 'rt+jwt', claims: refreshClaims })
    await expect(verifyRefreshToken({ token })).resolves.toStrictEqual({
      userId: refreshClaims.sub,
      familyId: refreshClaims.sid,
      tokenId: refreshClaims.jti,
    })
  })

  test('期限を過ぎたトークンは expired', async () => {
    freezeTime()
    const token = await signTestJwt({ typ: 'rt+jwt', claims: refreshClaims })
    vi.setSystemTime(NOW.getTime() + 601_000)
    expect(await readFailure(verifyRefreshToken({ token }))).toBe('expired')
  })

  test('アクセストークンはリフレッシュトークンとして通らない', async () => {
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    expect(await readFailure(verifyRefreshToken({ token }))).toBe('invalid')
  })

  test('正しく署名されていても、sid と jti の無いトークンは invalid', async () => {
    freezeTime()
    const { sid: _sid, jti: _jti, ...claims } = refreshClaims
    const token = await signTestJwt({ typ: 'rt+jwt', claims })
    expect(await readFailure(verifyRefreshToken({ token }))).toBe('invalid')
  })
})

describe('signSecondFactorToken', () => {
  test('EdDSA で署名し、鍵（kid）を示し、2 段階目のトークンの印（typ）を付ける', async () => {
    const token = await signSecondFactorToken({ userId: secondFactorClaims.sub })
    expect(readJwtHeader(token)).toStrictEqual({
      alg: 'EdDSA',
      typ: '2fa+jwt',
      kid: env.JWT_PRIVATE_KEY.kid,
    })
  })

  test('クレームは iss・aud・sub・iat・exp（10 分後）だけ', async () => {
    freezeTime()
    const token = await signSecondFactorToken({ userId: secondFactorClaims.sub })
    expect(readJwtPayload(token)).toStrictEqual(secondFactorClaims)
  })
})

describe('verifySecondFactorToken', () => {
  test('この API が署名したトークンから、1 段階目を通ったユーザーの ID が得られる', async () => {
    const token = await signSecondFactorToken({ userId: secondFactorClaims.sub })
    await expect(verifySecondFactorToken({ token })).resolves.toStrictEqual({
      userId: secondFactorClaims.sub,
    })
  })

  test('トークンは期限の 1 秒前まで通る', async () => {
    freezeTime()
    const token = await signSecondFactorToken({ userId: secondFactorClaims.sub })
    vi.setSystemTime(NOW.getTime() + 599_000)
    await expect(verifySecondFactorToken({ token })).resolves.toStrictEqual({
      userId: secondFactorClaims.sub,
    })
    vi.setSystemTime(NOW.getTime() + 601_000)
    expect(await readFailure(verifySecondFactorToken({ token }))).toBe('expired')
  })

  test('アクセストークンは 2 段階目のトークンとして通らない', async () => {
    const token = await signAccessToken({ userId: accessClaims.sub, deviceId: accessClaims.sid })
    expect(await readFailure(verifySecondFactorToken({ token }))).toBe('invalid')
  })

  test('リフレッシュトークンは 2 段階目のトークンとして通らない', async () => {
    freezeTime()
    const token = await signTestJwt({ typ: 'rt+jwt', claims: refreshClaims })
    expect(await readFailure(verifySecondFactorToken({ token }))).toBe('invalid')
  })

  test('2 段階目のトークンは、アクセストークンとしてもリフレッシュトークンとしても通らない', async () => {
    const token = await signSecondFactorToken({ userId: secondFactorClaims.sub })
    expect(await readFailure(verifyAccessToken({ token }))).toBe('invalid')
    expect(await readFailure(verifyRefreshToken({ token }))).toBe('invalid')
  })

  test.each([
    ['別の iss', { ...secondFactorClaims, iss: 'someone-else' }, '2fa+jwt'],
    ['別の aud', { ...secondFactorClaims, aud: 'zod-openapi-hono-auth-api' }, '2fa+jwt'],
    ['別の typ', secondFactorClaims, 'at+jwt'],
    ['ユーザー ID でない sub', { ...secondFactorClaims, sub: 'NOT A CUID' }, '2fa+jwt'],
  ])('正しく署名されていても、%s のトークンは invalid', async (_name, claims, typ) => {
    freezeTime()
    const token = await signTestJwt({ typ, claims })
    expect(await readFailure(verifySecondFactorToken({ token }))).toBe('invalid')
  })
})

describe('readJwks', () => {
  test('環境変数の公開鍵を返す', () => {
    expect(readJwks()).toBe(env.JWT_PUBLIC_KEYS)
    expect(readJwks().keys).toStrictEqual([
      {
        kty: 'OKP',
        crv: 'Ed25519',
        x: env.JWT_PRIVATE_KEY.x,
        kid: env.JWT_PRIVATE_KEY.kid,
        use: 'sig',
        alg: 'EdDSA',
      },
    ])
  })
})
