import { describe, expect, test } from 'vite-plus/test'

import { readEmailVerificationLink, readPasswordResetLink } from './mailedLink'

const MINUTE = 60 * 1000
const START = new Date('2026-12-01T00:00:00.000Z').getTime()
const at = (minutes: number) => new Date(START + minutes * MINUTE)

describe('readEmailVerificationLink', () => {
  test('accepted: 送ったリンクで期限内。リンクを送った先のアドレスを持つ', () => {
    expect(
      readEmailVerificationLink({
        tmp: { email: 'taro@example.com', expiresAt: at(24 * 60) },
        now: at(10),
      }),
    ).toStrictEqual({ type: 'accepted', email: 'taro@example.com' })
  })

  test('accepted: リンクの期限の 1 ミリ秒前', () => {
    expect(
      readEmailVerificationLink({
        tmp: { email: 'taro@example.com', expiresAt: at(24 * 60) },
        now: new Date(at(24 * 60).getTime() - 1),
      }),
    ).toStrictEqual({ type: 'accepted', email: 'taro@example.com' })
  })

  test('rejected: リンクの期限ちょうど', () => {
    expect(
      readEmailVerificationLink({
        tmp: { email: 'taro@example.com', expiresAt: at(24 * 60) },
        now: at(24 * 60),
      }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: リンクの期限を過ぎた後', () => {
    expect(
      readEmailVerificationLink({
        tmp: { email: 'taro@example.com', expiresAt: at(24 * 60) },
        now: at(24 * 60 + 1),
      }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: 知らないリンク（送っていない、または使用済み）', () => {
    expect(readEmailVerificationLink({ tmp: undefined, now: at(10) })).toStrictEqual({
      type: 'rejected',
    })
  })

  test('rejected: 知らないリンクと期限切れのリンクは同じ答えになり、アドレスを持たない', () => {
    expect(readEmailVerificationLink({ tmp: undefined, now: at(10) })).toStrictEqual(
      readEmailVerificationLink({
        tmp: { email: 'taro@example.com', expiresAt: at(5) },
        now: at(10),
      }),
    )
  })
})

describe('readPasswordResetLink', () => {
  test('accepted: 送ったリンクで期限内。再設定を頼んだユーザーを持つ', () => {
    expect(
      readPasswordResetLink({
        reset: { userId: 'tz4a98xxat96iws9zmbrgj3a', expiresAt: at(30) },
        now: at(10),
      }),
    ).toStrictEqual({ type: 'accepted', userId: 'tz4a98xxat96iws9zmbrgj3a' })
  })

  test('accepted: リンクの期限の 1 ミリ秒前', () => {
    expect(
      readPasswordResetLink({
        reset: { userId: 'tz4a98xxat96iws9zmbrgj3a', expiresAt: at(30) },
        now: new Date(at(30).getTime() - 1),
      }),
    ).toStrictEqual({ type: 'accepted', userId: 'tz4a98xxat96iws9zmbrgj3a' })
  })

  test('rejected: リンクの期限ちょうど', () => {
    expect(
      readPasswordResetLink({
        reset: { userId: 'tz4a98xxat96iws9zmbrgj3a', expiresAt: at(30) },
        now: at(30),
      }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: リンクの期限を過ぎた後', () => {
    expect(
      readPasswordResetLink({
        reset: { userId: 'tz4a98xxat96iws9zmbrgj3a', expiresAt: at(30) },
        now: at(31),
      }),
    ).toStrictEqual({ type: 'rejected' })
  })

  test('rejected: 知らないリンク（送っていない、または使用済み）', () => {
    expect(readPasswordResetLink({ reset: undefined, now: at(10) })).toStrictEqual({
      type: 'rejected',
    })
  })

  test('rejected: 知らないリンクと期限切れのリンクは同じ答えになり、ユーザーを持たない', () => {
    expect(readPasswordResetLink({ reset: undefined, now: at(10) })).toStrictEqual(
      readPasswordResetLink({
        reset: { userId: 'tz4a98xxat96iws9zmbrgj3a', expiresAt: at(5) },
        now: at(10),
      }),
    )
  })
})
