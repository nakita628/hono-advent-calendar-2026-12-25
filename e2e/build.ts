/**
 * アプリを 1 つ、カバレッジを数える命令を埋め込んでビルドする。
 *
 *   node ../../e2e/build.ts   （アプリのディレクトリで動かす）
 *
 * アプリの設定（vite.config.ts）はそのまま読み、Istanbul のプラグインを足すだけなので、テストするのは
 * 本番と同じビルドになる。画面と Worker の両方に埋め込む。
 *
 * できたものは、アプリのディレクトリからここ（.output/）へ移す。計測用のビルドが残っていると、間違えて
 * デプロイしてしまうため。
 */
import { execFileSync } from 'node:child_process'
import { globSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import istanbul from 'istanbul-lib-coverage'
import { createInstrumenter } from 'istanbul-lib-instrument'
import { createBuilder, loadConfigFromFile, mergeConfig } from 'vite'

const root = process.cwd()
const output = join(import.meta.dirname, '.output', basename(root))

// 生成されたファイルと、型やスタイルだけのファイルは数えない。
const files = new Set(
  globSync('src/**/*.{ts,tsx}', { cwd: root })
    .filter(
      (file) =>
        !/(?:\.test\.ts|\.gen\.ts|\.d\.ts|\.stylex\.ts)$/u.test(file) &&
        !['src/api/routes/index.ts', 'src/hooks/index.ts', 'src/db/schema.ts'].includes(file),
    )
    .map((file) => join(root, file)),
)

const instrumenter = createInstrumenter({
  esModules: true,
  preserveComments: true,
  produceSourceMap: true,
  coverageGlobalScope: 'globalThis',
  coverageGlobalScopeFunc: false,
  parserPlugins: ['typescript', 'jsx'],
})
const coverage = istanbul.createCoverageMap()

const loaded = await loadConfigFromFile(
  { command: 'build', mode: 'production' },
  'vite.config.ts',
  root,
)
const builder = await createBuilder(
  mergeConfig(
    {
      root,
      configFile: false,
      logLevel: 'warn',
      plugins: [
        {
          name: 'istanbul',
          // ほかのプラグインより先に、書いたままのソースを見る。行の番号がソースと同じになる。
          enforce: 'pre',
          transform(code: string, id: string) {
            const file = id.replace(/\?.*$/u, '')
            if (!files.has(file)) {
              return undefined
            }
            // StyleX は、スタイルの定義も、条件による選び分けも、コンパイルして消す。分岐として残らない
            // ので、数えない。
            const source = code.replaceAll(
              /^(?=const \w+ = stylex\.(?:create|keyframes)\()|(?<=stylex\.props\(.*, )(?=[\w.]+ \? )/gmu,
              '/* istanbul ignore next */ ',
            )
            const instrumented = instrumenter.instrumentSync(source, file)
            coverage.addFileCoverage(instrumenter.lastFileCoverage())
            return { code: instrumented, map: JSON.stringify(instrumenter.lastSourceMap()) }
          },
        },
      ],
    },
    loaded?.config ?? {},
  ),
)
await builder.buildApp()

// ビルドに入らなかったファイルも、1 度も通らなかったものとして数える。
for (const file of files) {
  if (!coverage.files().includes(file)) {
    instrumenter.instrumentSync(readFileSync(file, 'utf8'), file)
    coverage.addFileCoverage(instrumenter.lastFileCoverage())
  }
}

rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
renameSync(join(root, '.cloudflare/output/v1/workers/default'), join(output, 'worker'))
mkdirSync(join(output, 'coverage'))
writeFileSync(join(output, 'coverage/build.json'), JSON.stringify(coverage))
// テーブルは、スキーマ（src/db/schema.ts）から作る。migrations/ は git に入っていない。
writeFileSync(join(output, 'schema.sql'), execFileSync('pnpm', ['exec', 'drizzle-kit', 'export']))
