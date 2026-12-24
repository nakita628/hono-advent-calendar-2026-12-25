import { createHash, randomUUID } from 'node:crypto'
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import { devices, expect } from '@playwright/test'
import istanbul from 'istanbul-lib-coverage'
import type { CoverageMap } from 'istanbul-lib-coverage'
import { exportJWK, generateKeyPair, generateSecret } from 'jose'
import { Miniflare } from 'miniflare'
import { Secret, TOTP } from 'otpauth'
import * as z from 'zod'

import { test as base } from './gif.ts'

/** Resend が受け取ったメール。`link` は本文の最初のリンク。 */
type Mail = {
  readonly to: string
  readonly from: string
  readonly subject: string
  readonly text: string
  readonly html: string
  readonly link: string
}

/** 外のサービス（GitHub / Google / Resend）の応答。`disconnect` は、応答せずに接続を切る。 */
type Answer = { readonly status: number; readonly body: unknown } | 'disconnect'

type Server = {
  readonly miniflare: Miniflare
  readonly origin: string
  readonly db: Awaited<ReturnType<Miniflare['getD1Database']>>
  /** Worker の環境変数。テストが自分でトークンに署名するときは、ここの鍵を使う。 */
  readonly env: Readonly<Record<string, string | undefined>>
  /** Worker が出したログ */
  readonly logs: string[]
  /** 外のサービスの応答を差し替える。キーは `api.github.com/user` のような、ホストとパス。 */
  readonly answers: Map<string, Answer>
  /** 認可のコードと、認可したときの内容 */
  readonly grants: Map<string, { readonly challenge: string; readonly redirectUri: string }>
  /** 宛先に届いた、まだ読んでいないメールを古い順に 1 通読む。届くまで待つ。 */
  readonly readMail: (to: string) => Promise<Mail>
  /** 宛先に届いた、まだ読んでいないメールの数 */
  readonly countMails: (to: string) => number
}

type WorkerFixtures = {
  readonly coverage: CoverageMap
  /** アプリを 1 つ動かす。環境変数は上書きでき、`undefined` にすると、設定しなかったことになる。 */
  readonly startServer: (env?: Server['env']) => Promise<Server>
  readonly server: Server
}

type TestFixtures = {
  readonly db: Server['db']
  /** このテストの間に Worker が出したログ */
  readonly logs: Server['logs']
  /** このテストの間だけ、外のサービスの応答を差し替える。 */
  readonly answers: Server['answers']
  /** このテストの間だけ、テーブルを使えなくする。 */
  readonly breakTable: (table: string) => Promise<void>
  /**
   * このテストの間だけ、テーブルへの書き込みに割り込む。何も渡さなければ失敗する。`raise` は SQLite の
   * `RAISE()` の中身で、`ABORT, '<エラー>'` ならそのエラーで失敗し、`IGNORE` なら何も書かずに成功する。
   */
  readonly interceptWrite: (
    event: 'INSERT' | 'DELETE',
    table: string,
    raise?: string,
  ) => Promise<void>
  /** パスワードで登録したユーザー。登録に使った iPhone でも、ログインしたままになっている。 */
  readonly user: { readonly name: string; readonly email: string; readonly password: string }
  /** `user` が 2 段階認証に使う認証アプリとリカバリーコード */
  readonly authenticator: { readonly totp: TOTP; readonly recoveryCodes: readonly string[] }
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  // 画面と Worker が数えたもの。すべてのテストの後で、coverage.ts が 1 つにまとめる。
  coverage: [
    async ({ app }, use) => {
      const coverage = istanbul.createCoverageMap()
      await use(coverage)
      const directory = join(import.meta.dirname, '.output', app, 'coverage')
      mkdirSync(directory, { recursive: true })
      writeFileSync(join(directory, `${randomUUID()}.json`), JSON.stringify(coverage))
    },
    { scope: 'worker' },
  ],

  // ビルドしたアプリを Miniflare で動かす。D1 は空で、メモリの中にある。外へのリクエストはすべて、
  // ここの偽の GitHub / Google / Resend が受ける。
  startServer: [
    async ({ app, coverage }, use) => {
      const output = join(import.meta.dirname, '.output', app)
      const config = JSON.parse(readFileSync(join(output, 'worker/worker.config.json'), 'utf8'))
      const servers: Miniflare[] = []

      // いま署名に使う鍵と、入れ替える前の鍵。前の鍵には、間違えて秘密の部分（`d`）まで貼ってある。
      const current = await generateKeyPair('EdDSA', { extractable: true })
      const retired = await generateKeyPair('EdDSA', { extractable: true })
      const privateJwk = {
        ...(await exportJWK(current.privateKey)),
        kid: 'current',
        alg: 'EdDSA',
      }
      const publicJwks = {
        keys: [
          { ...(await exportJWK(current.publicKey)), kid: 'current', alg: 'EdDSA', use: 'sig' },
          { ...(await exportJWK(retired.privateKey)), kid: 'retired', alg: 'EdDSA', use: 'sig' },
        ],
      }
      const encryptionKey = await exportJWK(await generateSecret('A256GCM', { extractable: true }))

      await use(async (overrides = {}) => {
        const env = {
          JWT_PRIVATE_KEY: JSON.stringify(privateJwk),
          JWT_PUBLIC_KEYS: JSON.stringify(publicJwks),
          TOTP_ENCRYPTION_KEY: encryptionKey.k ?? '',
          GITHUB_CLIENT_ID: 'e2e-github-client-id',
          GITHUB_CLIENT_SECRET: 'e2e-github-client-secret',
          GOOGLE_CLIENT_ID: 'e2e-google-client-id',
          GOOGLE_CLIENT_SECRET: 'e2e-google-client-secret',
          RESEND_API_KEY: 're_e2e',
          RESEND_BASE_URL: 'https://resend.test',
          MAIL_FROM: 'E2E <auth@example.com>',
          ...overrides,
        }
        const logs: string[] = []
        const mails: Mail[] = []
        const answers: Server['answers'] = new Map()
        const grants: Server['grants'] = new Map()

        const miniflare = new Miniflare({
          host: '127.0.0.1',
          port: 0,
          handleStructuredLogs: (log) => {
            logs.push(stripVTControlCharacters(log.message))
          },
          workers: [
            {
              config: {
                ...config,
                env: {
                  DB: { type: 'd1', id: 'e2e' },
                  // 回数制限は、アプリの設定（cloudflare.config.ts）の値をそのまま使う。
                  LOGIN_RATE_LIMITER: config.env.LOGIN_RATE_LIMITER,
                  MAIL_RATE_LIMITER: config.env.MAIL_RATE_LIMITER,
                  ...Object.fromEntries(
                    Object.entries(env)
                      .filter(([, value]) => value !== undefined)
                      .map(([name, value]) => [name, { type: 'text', value }]),
                  ),
                },
                manifest: {
                  mainModule: 'entry.js',
                  modules: Object.fromEntries(
                    [
                      join(import.meta.dirname, 'entry.js'),
                      ...globSync(join(output, 'worker/bundle/**/*.js')),
                    ].map((file) => [
                      file.endsWith('/entry.js')
                        ? 'entry.js'
                        : relative(join(output, 'worker/bundle'), file),
                      { type: 'esm', contents: readFileSync(file, 'utf8') },
                    ]),
                  ),
                },
                assets: {
                  ...config.assets,
                  directory: join(output, 'worker/assets'),
                  hasUserWorker: true,
                },
              },
              dev: {
                outboundService: {
                  type: 'node-handler',
                  handler: async (req, res) => {
                    const body = Buffer.concat(await Array.fromAsync(req)).toString('utf8')
                    const url = `${req.headers.host}${req.url}`
                    const answer =
                      answers.get(url) ??
                      (() => {
                        switch (url) {
                          case 'resend.test/emails': {
                            const mail = JSON.parse(body)
                            const [link = ''] = /https?:\/\/\S+/u.exec(mail.text) ?? []
                            mails.push({ ...mail, link })
                            return { status: 200, body: { id: randomUUID() } }
                          }
                          // 本物と同じように、登録したクライアントと、認可したときの内容を確かめる。
                          case 'github.com/login/oauth/access_token':
                          case 'oauth2.googleapis.com/token': {
                            const form =
                              url === 'github.com/login/oauth/access_token'
                                ? JSON.parse(body)
                                : Object.fromEntries(new URLSearchParams(body))
                            const grant = grants.get(form.code)
                            grants.delete(form.code)
                            const secrets = [env.GITHUB_CLIENT_SECRET, env.GOOGLE_CLIENT_SECRET]
                            return grant !== undefined &&
                              secrets.includes(form.client_secret) &&
                              form.redirect_uri === grant.redirectUri &&
                              createHash('sha256')
                                .update(form.code_verifier)
                                .digest('base64url') === grant.challenge
                              ? { status: 200, body: { access_token: 'e2e-access-token' } }
                              : { status: 400, body: { error: 'invalid_grant' } }
                          }
                          default:
                            return { status: 404, body: { message: `E2E: ${url} は無い` } }
                        }
                      })()
                    if (answer === 'disconnect') {
                      req.socket.destroy()
                      return
                    }
                    res
                      .writeHead(answer.status, { 'Content-Type': 'application/json' })
                      .end(
                        typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
                      )
                  },
                },
              },
            },
          ],
        })
        servers.push(miniflare)
        const { port } = await miniflare.ready
        const db = await miniflare.getD1Database('DB')
        await db.batch(
          readFileSync(join(output, 'schema.sql'), 'utf8')
            .split(';\n')
            .filter((statement) => statement.trim() !== '')
            .map((statement) => db.prepare(statement)),
        )
        return {
          miniflare,
          origin: `http://localhost:${port}`,
          db,
          env,
          logs,
          answers,
          grants,
          readMail: async (to) => {
            await expect
              .poll(() => mails.some((mail) => mail.to === to), { message: `${to} にメールが届く` })
              .toBe(true)
            const [mail] = mails.splice(
              mails.findIndex((candidate) => candidate.to === to),
              1,
            )
            if (mail === undefined) {
              throw new Error(`${to} にメールが届いていません`)
            }
            return mail
          },
          countMails: (to) => mails.filter((mail) => mail.to === to).length,
        }
      })

      for (const miniflare of servers) {
        const response = await miniflare.dispatchFetch('http://localhost/api/__coverage__')
        coverage.merge(z.record(z.string(), z.any()).parse(await response.json()))
        await miniflare.dispose()
      }
    },
    { scope: 'worker' },
  ],

  server: [async ({ startServer }, use) => use(await startServer()), { scope: 'worker' }],

  baseURL: async ({ server }, use) => use(server.origin),

  context: async ({ context, coverage }, use) => {
    await context.exposeFunction('collectCoverage', (counted: string) => {
      coverage.merge(JSON.parse(counted))
    })
    await context.addInitScript(() => {
      window.addEventListener('beforeunload', () => {
        Reflect.get(window, 'collectCoverage')(JSON.stringify(Reflect.get(window, '__coverage__')))
      })
    })
    await use(context)
    for (const page of context.pages()) {
      const counted = await page.evaluate(() => JSON.stringify(Reflect.get(window, '__coverage__')))
      coverage.merge(JSON.parse(counted ?? '{}'))
    }
  },

  db: async ({ server }, use) => use(server.db),

  logs: async ({ server }, use) => {
    server.logs.splice(0)
    await use(server.logs)
  },

  answers: async ({ server }, use) => {
    await use(server.answers)
    server.answers.clear()
  },

  breakTable: async ({ db }, use) => {
    const broken: string[] = []
    await use(async (table) => {
      await db.prepare(`ALTER TABLE ${table} RENAME TO ${table}_broken`).run()
      broken.push(table)
    })
    for (const table of broken) {
      await db.prepare(`ALTER TABLE ${table}_broken RENAME TO ${table}`).run()
    }
  },

  interceptWrite: async ({ db }, use) => {
    const triggers: string[] = []
    await use(async (event, table, raise = `ABORT, 'E2E: ${event} ${table}'`) => {
      const trigger = `intercept_${event}_${table}`
      await db
        .prepare(
          `CREATE TRIGGER ${trigger} BEFORE ${event} ON ${table} BEGIN SELECT RAISE(${raise}); END`,
        )
        .run()
      triggers.push(trigger)
    })
    for (const trigger of triggers) {
      await db.prepare(`DROP TRIGGER ${trigger}`).run()
    }
  },

  page: async ({ page, context, server }, use) => {
    // GitHub / Google の認可の画面。本物と同じように、別のサイトから始まる画面の移動で、コールバックに
    // 戻る。アプリからのリダイレクトで開くので、Playwright の `route` では捕まえられない。
    const cdp = await context.newCDPSession(page)
    await cdp.send('Fetch.enable', {
      patterns: [
        { urlPattern: 'https://github.com/login/oauth/authorize*' },
        { urlPattern: 'https://accounts.google.com/o/oauth2/v2/auth*' },
      ],
    })
    cdp.on('Fetch.requestPaused', (paused) => {
      const { searchParams } = new URL(paused.request.url)
      const redirectUri = searchParams.get('redirect_uri') ?? ''
      const state = searchParams.get('state') ?? ''
      const code = randomUUID()
      server.grants.set(code, { challenge: searchParams.get('code_challenge') ?? '', redirectUri })
      const approved = `${redirectUri}?${new URLSearchParams({ code, state })}`
      const denied = `${redirectUri}?${new URLSearchParams({ error: 'access_denied', state })}`
      const body = `<p>テスト用の認可画面（GitHub / Google の代わり）</p><a href="${approved}">認可する</a> <a href="${denied}">やめる</a>`
      void cdp.send('Fetch.fulfillRequest', {
        requestId: paused.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body: Buffer.from(body).toString('base64'),
      })
    })
    await use(page)
  },

  // 画面を通さずに API を呼ぶ。Cookie はブラウザと同じように覚え、`Origin` もこのサイトにする。
  request: async ({ playwright, server }, use) => {
    const request = await playwright.request.newContext({
      baseURL: server.origin,
      extraHTTPHeaders: { origin: server.origin },
    })
    await use(request)
    await request.dispose()
  },

  user: async ({ playwright, server }, use) => {
    const user = {
      name: '山田 太郎',
      email: `taro-${randomUUID().slice(0, 8)}@example.com`,
      password: 'correct-horse-battery-staple',
    }
    const request = await playwright.request.newContext({
      baseURL: server.origin,
      userAgent: devices['iPhone 15'].userAgent,
    })
    await request.post('/api/email-verifications', { data: { email: user.email } })
    const mail = await server.readMail(user.email)
    const token = new URLSearchParams(new URL(mail.link).hash.slice(1)).get('token')
    const registered = await request.post('/api/users', {
      data: { token, name: user.name, password: user.password },
    })
    expect(registered.status()).toBe(201)
    await request.dispose()
    await use(user)
  },

  authenticator: async ({ playwright, server, user }, use) => {
    const request = await playwright.request.newContext({
      baseURL: server.origin,
      extraHTTPHeaders: { origin: server.origin },
    })
    await request.post('/api/session', { data: { email: user.email, password: user.password } })
    const setup = await (await request.post('/api/me/totp')).json()
    const totp = new TOTP({ secret: Secret.fromBase32(setup.secret) })
    const enabled = await request.put('/api/me/totp', { data: { code: totp.generate() } })
    expect(enabled.status()).toBe(200)
    const { recoveryCodes } = await enabled.json()
    // 1 度使ったコードは通らない。テストがいまのコードをすぐに使えるように、使った記録を消す。
    await server.db.prepare('DELETE FROM user_totp_use').run()
    await request.delete('/api/session')
    await request.dispose()
    await use({ totp, recoveryCodes })
  },
})

export { expect } from '@playwright/test'
