import { describe, expect, test } from 'vite-plus/test'

import { makeDeviceName } from './device'

describe('makeDeviceName', () => {
  test('ブラウザと OS の名前を並べる', () => {
    expect(makeDeviceName({ browser: 'Chrome', os: 'macOS' })).toBe('Chrome（macOS）')
  })

  test('OS が分からなければ、ブラウザの名前だけにする', () => {
    expect(makeDeviceName({ browser: 'Googlebot', os: undefined })).toBe('Googlebot')
  })

  test('ブラウザも分からなければ、不明な端末とする', () => {
    expect(makeDeviceName({ browser: undefined, os: undefined })).toBe('不明な端末')
  })
})
