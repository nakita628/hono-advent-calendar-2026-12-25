/**
 * E2E のカバレッジを、アプリごとに 1 つにまとめて表示する。100% でなければ失敗にする。
 *
 *   node coverage.ts   （playwright test の後で）
 *
 * 行ごとの結果は `.output/<アプリ>/report/index.html` で見られる。
 */
import { globSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import istanbul from 'istanbul-lib-coverage'
import report from 'istanbul-lib-report'
import reports from 'istanbul-reports'

for (const output of globSync(join(import.meta.dirname, '.output/*'))) {
  const coverage = istanbul.createCoverageMap()
  for (const file of globSync(join(output, 'coverage/*.json'))) {
    coverage.merge(JSON.parse(readFileSync(file, 'utf8')))
  }
  const { statements, branches, functions, lines } = coverage.getCoverageSummary().toJSON()
  console.log(
    [
      `\n${basename(output)}（${coverage.files().length} ファイル）`,
      `  文 ${statements.pct}%（${statements.covered}/${statements.total}）`,
      `  分岐 ${branches.pct}%（${branches.covered}/${branches.total}）`,
      `  関数 ${functions.pct}%（${functions.covered}/${functions.total}）`,
      `  行 ${lines.pct}%（${lines.covered}/${lines.total}）`,
    ].join('\n'),
  )

  const context = report.createContext({
    dir: join(output, 'report'),
    coverageMap: coverage,
    defaultSummarizer: 'nested',
  })
  reports.create('html').execute(context)
  if ([statements, branches, functions, lines].some((kind) => kind.pct < 100)) {
    // 通らなかった行があるファイルだけを並べる。
    reports.create('text', { skipEmpty: true, skipFull: true, maxCols: 160 }).execute(context)
    console.error('カバレッジが 100% ではありません')
    process.exitCode = 1
  }
}
