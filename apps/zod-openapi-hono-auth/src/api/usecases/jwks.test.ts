import { expect, test } from 'vite-plus/test'

import { env } from '@/data'

import { readJwks } from './jwks'

test('readJwks は環境変数の公開鍵を返す', () => {
  expect(readJwks()).toBe(env.JWT_PUBLIC_KEYS)
})
