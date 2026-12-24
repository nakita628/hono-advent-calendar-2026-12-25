import { describe, expect, test } from 'vite-plus/test'

import { readUserAgent } from './userAgents'

describe('readUserAgent', () => {
  test.each([
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
      { browser: 'Chrome', os: 'macOS' },
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
      { browser: 'Safari', os: 'iOS' },
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
      { browser: 'Microsoft Edge', os: 'Windows' },
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0',
      { browser: 'Firefox', os: 'Linux' },
    ],
  ])('%s: ブラウザと OS が分かる', (userAgent, expected) => {
    expect(readUserAgent({ userAgent })).toStrictEqual(expected)
  })

  test('OS の無い User-Agent からは、名前だけが分かる', () => {
    expect(
      readUserAgent({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://google.com)' }),
    ).toStrictEqual({ browser: 'Googlebot', os: undefined })
  })

  test.each([null, '', ' ', 'curl/8.14.1', 'Mozilla/5.0'])(
    '%j からは何も分からない。エラーにもしない',
    (userAgent) => {
      expect(readUserAgent({ userAgent })).toStrictEqual({ browser: undefined, os: undefined })
    },
  )
})
