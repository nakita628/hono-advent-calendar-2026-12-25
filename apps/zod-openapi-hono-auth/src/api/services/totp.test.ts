import { createId } from '@paralleldrive/cuid2'
import { decodeProtectedHeader, EncryptJWT } from 'jose'
import { Secret, TOTP } from 'otpauth'
import { describe, expect, test } from 'vite-plus/test'

import { generateTotpEncryptionKey } from '../../../scripts/keys.ts'
import { createRecoveryCodes, createTotpSecret, verifyTotpCode } from './totp'

// 時間ステップ 59,000,000 の始まり（30 秒 × 59,000,000）。
const COUNTER = 59_000_000
const NOW = new Date(COUNTER * 30 * 1000)

const userId = createId()

/** 認証アプリの代わり。秘密から、指定した時間ステップのコードを作る。 */
function codeAt(secret: string, counter: number) {
  return new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  }).generate({ timestamp: counter * 30 * 1000 })
}

/** 正しいコードと必ず違う 6 桁（1 桁目を 1 つずらす）。 */
function wrongCode(code: string) {
  return `${(Number(code[0]) + 1) % 10}${code.slice(1)}`
}

describe('createTotpSecret', () => {
  test('秘密は 160 ビットの乱数（base32 で 32 文字）で、毎回違う', async () => {
    const first = await createTotpSecret({ userId, email: 'taro@example.com' })
    const second = await createTotpSecret({ userId, email: 'taro@example.com' })
    expect(first.secret).toMatch(/^[A-Z2-7]{32}$/u)
    expect(second.secret).not.toBe(first.secret)
  })

  test('鍵 URI は、発行者・ラベル（メールアドレス）・秘密・SHA1・6 桁・30 秒を持つ', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    expect(created.uri).toBe(
      `otpauth://totp/zod-openapi-hono-auth:taro%40example.com?issuer=zod-openapi-hono-auth&secret=${created.secret}&algorithm=SHA1&digits=6&period=30`,
    )
  })

  test('保存する秘密は JWE（dir + A256GCM）で、秘密そのものは読めない', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    expect(created.encryptedSecret.split('.')).toHaveLength(5)
    expect(decodeProtectedHeader(created.encryptedSecret)).toStrictEqual({
      alg: 'dir',
      enc: 'A256GCM',
    })
    expect(created.encryptedSecret).not.toContain(created.secret)
  })
})

describe('verifyTotpCode', () => {
  test('いまの時間ステップのコードが通り、その時間ステップが返る', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: codeAt(created.secret, COUNTER),
        now: NOW,
        afterCounter: undefined,
      }),
    ).resolves.toBe(COUNTER)
  })

  test('時間ステップの終わり（29 秒後）でも同じコードが通る', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: codeAt(created.secret, COUNTER),
        now: new Date(NOW.getTime() + 29_000),
        afterCounter: undefined,
      }),
    ).resolves.toBe(COUNTER)
  })

  test.each([
    ['1 つ前', COUNTER - 1],
    ['1 つ後', COUNTER + 1],
  ])('時計のずれを見込んで、%s の時間ステップのコードも通る', async (_name, counter) => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: codeAt(created.secret, counter),
        now: NOW,
        afterCounter: undefined,
      }),
    ).resolves.toBe(counter)
  })

  test.each([
    ['2 つ前', COUNTER - 2],
    ['2 つ後', COUNTER + 2],
  ])('%s の時間ステップのコードは通らない', async (_name, counter) => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: codeAt(created.secret, counter),
        now: NOW,
        afterCounter: undefined,
      }),
    ).resolves.toBeUndefined()
  })

  test('間違ったコードは undefined', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: wrongCode(codeAt(created.secret, COUNTER)),
        now: NOW,
        afterCounter: undefined,
      }),
    ).resolves.toBeUndefined()
  })

  test('別の秘密のコードは undefined', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    const other = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: codeAt(other.secret, COUNTER),
        now: NOW,
        afterCounter: undefined,
      }),
    ).resolves.toBeUndefined()
  })

  test('コードが使えるのは 1 回だけ: 最後に受け付けた時間ステップ以前のコードは、正しくても通らない', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    const verify = (counter: number, afterCounter: number) =>
      verifyTotpCode({
        userId,
        encryptedSecret: created.encryptedSecret,
        code: codeAt(created.secret, counter),
        now: NOW,
        afterCounter,
      })
    await expect(verify(COUNTER, COUNTER)).resolves.toBeUndefined()
    await expect(verify(COUNTER - 1, COUNTER)).resolves.toBeUndefined()
    await expect(verify(COUNTER + 1, COUNTER)).resolves.toBe(COUNTER + 1)
    await expect(verify(COUNTER, COUNTER - 1)).resolves.toBe(COUNTER)
  })

  test('別のユーザーの行に入れた秘密は復号できない（sub がユーザー ID）', async () => {
    const created = await createTotpSecret({ userId, email: 'taro@example.com' })
    await expect(
      verifyTotpCode({
        userId: createId(),
        encryptedSecret: created.encryptedSecret,
        code: codeAt(created.secret, COUNTER),
        now: NOW,
        afterCounter: undefined,
      }),
    ).rejects.toThrow('unexpected "sub" claim value')
  })

  test('別の鍵で暗号化した秘密は復号できない', async () => {
    const secret = new Secret({ size: 20 }).base32
    const encryptedSecret = await new EncryptJWT({ secret })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setSubject(userId)
      .encrypt({ kty: 'oct', k: await generateTotpEncryptionKey() })
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret,
        code: codeAt(secret, COUNTER),
        now: NOW,
        afterCounter: undefined,
      }),
    ).rejects.toThrow('decryption operation failed')
  })

  test('JWE でない値は、間違ったコードではなくサーバーの欠陥として失敗する', async () => {
    await expect(
      verifyTotpCode({
        userId,
        encryptedSecret: 'not-a-jwe',
        code: '492039',
        now: NOW,
        afterCounter: undefined,
      }),
    ).rejects.toThrow('Invalid Compact JWE')
  })
})

describe('createRecoveryCodes', () => {
  test('4 文字 × 4 組のコードを 10 個作る。どれも違う', () => {
    const codes = createRecoveryCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/u)
    }
  })

  test('呼ぶたびに別のコードになる', () => {
    expect(createRecoveryCodes()).not.toStrictEqual(createRecoveryCodes())
  })
})
