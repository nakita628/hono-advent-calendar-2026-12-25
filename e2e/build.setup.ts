import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { test as base } from '@playwright/test'

// fixtures.ts の `test` は、できたビルドを動かす。まだ無いので、ここでは使わない。
const test = base.extend<object, { app: string }>({
  app: ['', { scope: 'worker', option: true }],
})

test('カバレッジを数えるビルドを作る', async ({ app }) => {
  test.setTimeout(120_000)
  await promisify(execFile)('node', [join(import.meta.dirname, 'build.ts')], {
    cwd: join(import.meta.dirname, '../apps', app),
    env: { ...process.env, NODE_ENV: 'production' },
  })
})
