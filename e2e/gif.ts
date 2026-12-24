import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { test as base } from '@playwright/test'
import sharp from 'sharp'

type GifFixtures = {
  /** 画面を録画するか。gif.config.ts で決める。 */
  readonly gif: boolean
}

type AppFixtures = {
  /** テストするアプリ（apps/ の下のディレクトリの名前）。playwright.config.ts で決める。 */
  readonly app: string
}

/**
 * `@gif-<名前>` の印が付いたテストの画面を録画し、アプリの `gif/<名前>.gif` に書き出す。README に貼る
 * GIF は、これで作る。
 *
 * fixtures.ts の `test` の元。録画しないときは、Playwright の `test` と同じ。
 */
export const test = base.extend<GifFixtures, AppFixtures>({
  app: ['', { scope: 'worker', option: true }],

  gif: [false, { option: true }],

  page: async ({ page, gif, app }, use, testInfo) => {
    const tag = testInfo.tags.find((candidate) => candidate.startsWith('@gif-'))
    if (!gif || tag === undefined) {
      await use(page)
      return
    }

    // 画面が変わるたびに、1 コマ届く。
    const frames: { readonly data: Buffer; readonly timestamp: number }[] = []
    await page.screencast.start({
      quality: 100,
      onFrame: (frame) => {
        frames.push(frame)
      },
    })
    let loadedAt = Infinity
    page.once('load', () => {
      loadedAt = Date.now()
    })
    // 操作する前に、その場所を枠で囲み、マウスを動かす。
    await page.screencast.showActions({
      duration: 600,
      style: {
        highlight: 'outline: 3px solid #2563eb; outline-offset: 2px; border-radius: 6px',
        title: 'display: none',
      },
    })
    await use(page)
    // 最後の画面を見る時間。お知らせ（トースト）も、この間に消える。
    await page.waitForTimeout(3000)
    await page.screencast.stop()
    const end = Date.now()
    if (testInfo.status !== 'passed') {
      return
    }

    // README に貼っても重くならないように、1 秒に 10 コマまでに間引く。
    const thinned = [
      ...new Map(frames.map((frame) => [Math.floor(frame.timestamp / 100), frame])).values(),
    ].map((frame, index, all) => ({
      ...frame,
      delay: Math.max(20, Math.round((all[index + 1]?.timestamp ?? end) - frame.timestamp)),
    }))
    // 白い画面や「読み込み中…」は飛ばし、最初のページが落ち着いたところから始める。
    const shown = thinned.slice(
      thinned.findIndex((frame) => frame.timestamp + frame.delay > loadedAt + 700),
    )
    const directory = join(import.meta.dirname, '../apps', app, 'gif')
    mkdirSync(directory, { recursive: true })
    await sharp(
      shown.map((frame) => frame.data),
      { join: { animated: true } },
    )
      // 画面は平らな色ばかりなので、色を散らさない。文字がくっきりし、ファイルも小さくなる。
      .gif({ delay: shown.map((frame) => frame.delay), dither: 0 })
      .toFile(join(directory, `${tag.slice('@gif-'.length)}.gif`))
  },
})
