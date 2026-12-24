import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

type Answers = Readonly<Record<string, { readonly status: number; readonly json: unknown }>>

type Scene = {
  readonly name: string
  readonly path: string
  readonly answers: Answers
  readonly act?: (page: Page) => Promise<void>
  /** 画面がここまで進んだら撮る、という目印の文 */
  readonly shows: string
}

const user = { id: 'u1', name: '函館 太郎', email: 'taro@example.com', totpEnabled: false }
const signedOut: Answers = { 'GET /api/me': { status: 401, json: {} } }
const signedIn: Answers = {
  'GET /api/me': { status: 200, json: user },
  'GET /api/me/devices': {
    status: 200,
    json: [
      {
        id: 'd1',
        name: 'Chrome（macOS）',
        current: true,
        createdAt: '2026-12-24T09:00:00.000Z',
        lastUsedAt: '2026-12-24T09:00:00.000Z',
      },
      {
        id: 'd2',
        name: 'Safari（iOS）',
        current: false,
        createdAt: '2026-12-20T09:00:00.000Z',
        lastUsedAt: '2026-12-23T09:00:00.000Z',
      },
    ],
  },
  'POST /api/me/totp': {
    status: 201,
    json: {
      secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
      uri: 'otpauth://totp/e2e:taro%40example.com?issuer=e2e&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
    },
  },
  'PUT /api/me/totp': {
    status: 200,
    json: { recoveryCodes: ['ABCD-EFGH-JKLM-NPQR', 'BCDE-FGHJ-KLMN-PQRS'] },
  },
}

const scenes: readonly Scene[] = [
  { name: 'ログイン', path: '/', answers: signedOut, shows: 'GitHub でログイン' },
  {
    name: 'ログインの失敗',
    path: '/',
    answers: { ...signedOut, 'POST /api/session': { status: 401, json: {} } },
    act: async (page) => {
      await page.getByLabel('メールアドレス').fill('taro@example.com')
      await page.getByLabel('パスワード').fill('password')
      await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    },
    shows: 'ログインできませんでした',
  },
  {
    name: '登録のメールを送った',
    path: '/',
    answers: { ...signedOut, 'POST /api/email-verifications': { status: 202, json: {} } },
    act: async (page) => {
      await page.getByRole('button', { name: 'アカウントを作成' }).click()
      await page.getByLabel('メールアドレス').fill('taro@example.com')
      await page.getByRole('button', { name: '登録のメールを送る' }).click()
    },
    shows: 'メールを確認してください',
  },
  { name: '登録', path: '/signup#token=e2e', answers: signedOut, shows: '登録を完了する' },
  {
    name: '使えないリンク',
    path: '/signup',
    answers: signedOut,
    shows: 'リンクが正しくありません',
  },
  {
    name: 'パスワードの再設定を頼む',
    path: '/forgot-password',
    answers: signedOut,
    shows: '再設定のメールを送る',
  },
  {
    name: '新しいパスワード',
    path: '/reset-password#token=e2e',
    answers: signedOut,
    shows: 'パスワードを変更',
  },
  {
    name: 'ログインの 2 段階目',
    path: '/second-factor',
    answers: signedOut,
    shows: 'リカバリーコード',
  },
  {
    name: 'アカウントと退会の確認',
    path: '/',
    answers: signedIn,
    act: async (page) => {
      await page.getByText('Safari（iOS）').waitFor()
      await page.getByRole('button', { name: '退会', exact: true }).click()
    },
    shows: '退会しますか',
  },
  {
    name: '2 段階認証の設定',
    path: '/',
    answers: signedIn,
    act: async (page) => {
      await page.getByText('Safari（iOS）').waitFor()
      await page.getByRole('button', { name: '設定する' }).click()
    },
    shows: 'QR コードを読み取って',
  },
  {
    name: 'リカバリーコード',
    path: '/',
    answers: signedIn,
    act: async (page) => {
      await page.getByText('Safari（iOS）').waitFor()
      await page.getByRole('button', { name: '設定する' }).click()
      await page.getByLabel('認証アプリに表示された 6 桁のコード').fill('123456')
      await page.getByRole('button', { name: '有効にする' }).click()
    },
    shows: 'ABCD-EFGH-JKLM-NPQR',
  },
  {
    name: '2 段階認証が有効',
    path: '/',
    answers: { ...signedIn, 'GET /api/me': { status: 200, json: { ...user, totpEnabled: true } } },
    act: (page) => page.getByText('Safari（iOS）').waitFor(),
    shows: '無効にする',
  },
]

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`見た目が 3 アプリで同じ（${colorScheme === 'light' ? '明るい' : '暗い'}配色）`, () => {
    test.use({ colorScheme, timezoneId: 'Asia/Tokyo', viewport: { width: 390, height: 844 } })

    for (const { name, path, answers, act, shows } of scenes) {
      test(name, async ({ page }, testInfo) => {
        const image = `${colorScheme}-${name}.png`
        for (const app of [
          'zod-openapi-hono-auth-neverthrow',
          'zod-openapi-hono-auth',
          'zod-openapi-hono-auth-effect',
        ]) {
          // Worker は動かさず、ビルドした画面と決まった応答だけを返す。
          const assets = join(import.meta.dirname, '../.output', app, 'worker/assets')
          await page.unrouteAll()
          await page.route('**/*', (route) => {
            const { pathname } = new URL(route.request().url())
            if (pathname.startsWith('/api/')) {
              return route.fulfill(
                answers[`${route.request().method()} ${pathname}`] ?? { status: 500, json: {} },
              )
            }
            const file = join(assets, pathname)
            return route.fulfill({
              path: extname(file) !== '' && existsSync(file) ? file : join(assets, 'index.html'),
            })
          })
          // ハッシュ（#token=…）だけが違う URL に移っても読み込み直すように、いったん離れる。
          await page.goto('about:blank')
          await page.goto(`http://localhost${path}`)
          await act?.(page)
          await expect(page.getByText(shows).first()).toBeVisible()
          // 押したボタンの上にポインターが残ると、ホバーの色で撮れることがある。
          await page.mouse.move(0, 0)

          const screenshot = await page.screenshot({ fullPage: true, animations: 'disabled' })
          if (app === 'zod-openapi-hono-auth-neverthrow') {
            const base = testInfo.snapshotPath(image)
            mkdirSync(dirname(base), { recursive: true })
            writeFileSync(base, screenshot)
          } else {
            // 同じ画面を撮り比べても、色が 1/255 だけ揺れることがある。その分だけを許す値にしてある。
            expect(screenshot, app).toMatchSnapshot(image, { threshold: 0.004, maxDiffPixels: 0 })
          }
        }
      })
    }
  })
}
