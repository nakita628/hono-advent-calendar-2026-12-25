/**
 * Runs the Worker `vp build` made on Miniflare, with a D1 in memory and the given secrets.
 * Used by the server of the E2E and by the tests of the startup checks.
 */
import { readFileSync } from 'node:fs'

import { Miniflare, Response as MiniflareResponse } from 'miniflare'

const output = new URL('../.cloudflare/output/v1/workers/default/', import.meta.url)

/** The secrets of the Worker (the bindings of cloudflare.config.ts, without the D1). */
export type WorkerSecrets = Readonly<Record<string, string>>

export function createWorker(options: {
  /** The port to listen on. Omitted: the Worker is only reached with `dispatchFetch`. */
  readonly port?: number
  readonly secrets: WorkerSecrets
  /** Answers the fetches of the Worker to the outside. Omitted: they fail. */
  readonly outbound?: (request: Request) => Promise<Response>
  /** Receives every line the Worker and the runtime print. Omitted: they are dropped. */
  readonly onOutput?: (line: string) => void
}) {
  const workerConfig = JSON.parse(readFileSync(new URL('worker.config.json', output), 'utf8'))
  return new Miniflare({
    host: '127.0.0.1',
    ...(options.port === undefined ? {} : { port: options.port }),
    handleStructuredLogs: (log) => {
      options.onOutput?.(log.message)
    },
    workers: [
      {
        config: {
          ...workerConfig,
          env: {
            DB: { type: 'd1', id: 'zod-openapi-hono-auth-effect-e2e' },
            ...Object.fromEntries(
              Object.entries(options.secrets).map(([name, value]) => [
                name,
                { type: 'text', value },
              ]),
            ),
          },
          manifest: {
            mainModule: 'index.js',
            modules: {
              'index.js': {
                type: 'esm',
                contents: readFileSync(new URL('bundle/index.js', output), 'utf8'),
              },
            },
          },
          assets: {
            ...workerConfig.assets,
            directory: new URL('assets', output).pathname,
            hasUserWorker: true,
          },
        },
        dev: {
          outboundService: {
            type: 'fetcher',
            // The Request / Response of Miniflare are the ones of undici: repack them as standard ones.
            handler: async (request) => {
              const body = ['GET', 'HEAD'].includes(request.method)
                ? undefined
                : await request.text()
              const response = options.outbound
                ? await options.outbound(
                    new Request(request.url, {
                      method: request.method,
                      headers: Object.fromEntries(request.headers.entries()),
                      ...(body === undefined ? {} : { body }),
                    }),
                  )
                : Response.json({ error: 'E2E: no outbound' }, { status: 502 })
              return new MiniflareResponse(await response.text(), {
                status: response.status,
                headers: Object.fromEntries(response.headers.entries()),
              })
            },
          },
        },
      },
    ],
  })
}
