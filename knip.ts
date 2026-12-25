// knip（https://knip.dev）の設定。使っていないファイル・export・依存を見つける。
//
//   pnpm knip                テストと設定ファイルも含めて調べる
//   pnpm knip --production   本番で動くコードだけを調べる。テストからしか使っていないものが見つかる
//
// 方針（knip のベストプラクティスに沿う）:
// - 見つかったものは、コードのほうを直す（消す・`export` を外す）。
// - Vite・Vitest・Cloudflare・Drizzle・Panda CSS・TanStack Router・Playwright などの設定ファイルは、knip の
//   プラグインが読む。ここに書くのは、それでも knip から見えないものだけにして、理由を添える。
// - `!` を付けたものが、本番で動くコード。
// - 当てはまるものがなくなった設定はエラーにして、古いまま残らないようにする。

import type { KnipConfig } from 'knip'

export default {
  workspaces: {
    // 3 つのアプリを、同じ決まりで調べる。
    'apps/*': {
      entry: [
        // TanStack Router が作る、ルートの一覧。git に入れていないので、名指ししないと中の import が
        // 数えられず、どのルートの `Route` も使っていないことになる。
        'src/routeTree.gen.ts!',
        // API の定義と、それを読む道具の設定。typespeclint は Effect 版だけで使っている。
        'main.tsp',
        '{hono-takibi,typespeclint}.config.ts',
      ],
      // 直下のファイルを `*` と書くと、本番モードで `src` まで外れる（`!` の無いものは、除外に変わるため）。
      project: ['src/**!', '{scripts,test,lint}/**', '*.*'],
      // Panda CSS を使うアプリの postcss.config.cjs。package.json に `postcss` が無いので、このプラグインは
      // 自動では有効にならない。
      postcss: true,
      // hono-takibi が main.tsp から作るファイル。使うかどうかに関わらず、すべてのスキーマとフックを
      // export する。ファイルごと使わなくなったときは、報告される。
      ignoreIssues: {
        'src/api/routes/index.ts': ['exports', 'types'],
        'src/hooks/index.ts': ['exports', 'types'],
      },
    },
    e2e: {
      // build.setup.ts が、別のプロセスとして動かす。
      entry: ['build.ts'],
      // entry.js は、テストする Worker の中で動く。fixtures.ts が文字列で指していて、import する index.js は、
      // ビルドしたアプリ。
      project: ['**', '!entry.js'],
      // build.ts がアプリのディレクトリで動かすので、アプリに入っているものを使う。
      ignoreBinaries: ['drizzle-kit'],
      // miniflare の型定義が import するのに、miniflare の依存には書かれていない。入れておかないと、DB などの
      // 型が、エラーも出ないまま any になる。
      ignoreDependencies: ['@cloudflare/workers-types'],
    },
  },
  compilers: {
    // TypeSpec の `import "@typespec/http";` は、そのまま ES の import として読める。
    tsp: (text: string) => text.match(/^import .+$/gmu)?.join('\n') ?? '',
    // schema.prisma の `provider = "hekireki-drizzle"` は、hekireki に入っているコマンドを指す。
    prisma: (text: string) =>
      Array.from(
        text.matchAll(/provider\s*=\s*"(hekireki-[^"]+)"/gu),
        (match) => `$\`${match[1]}\``,
      ).join('\n'),
  },
  treatConfigHintsAsErrors: true,
} satisfies KnipConfig
