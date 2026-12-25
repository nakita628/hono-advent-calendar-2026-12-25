import { Converter, ReflectionFlag, ReflectionKind } from 'typedoc'

/** @type {Partial<import('typedoc').TypeDocOptions>} */
export default {
  name: 'hono-advent-calendar-2026-12-25',
  // 3 つのアプリを別々に変換して、1 つのサイトにまとめる。どのアプリも packageOptions の設定で変換する。
  entryPoints: ['apps/*'],
  entryPointStrategy: 'packages',
  packageOptions: {
    entryPoints: ['src'],
    entryPointStrategy: 'expand',
    exclude: ['**/*.test.*', 'src/routeTree.gen.ts'],
    // エラーのクラスが Effect や Error から受け継いだ項目は載せない。
    excludeExternals: true,
    // hono-takibi が生成する src/api/routes/index.ts には、使われない定数がある。
    compilerOptions: { noUnusedLocals: false },
    validation: { notExported: false },
  },
  // apps/*/docs/README.md は、hekireki が schema.prisma から作る DB の説明。
  projectDocuments: ['e2e/README.md', 'apps/*/docs/README.md'],
  displayBasePath: '.',
  out: 'dist-docs',
  lang: 'ja',
  highlightLanguages: ['bash', 'sql', 'tsx', 'typescript'],
  // 図は、ページを開いたときに unpkg から読み込む mermaid が描く。既定の latest だと、新しい版が出た日に
  // 図が出なくなることがある（13.0.0 はシーケンス図の部品を読み込めない）。
  mermaidVersion: '12.4.1',
  headings: { readme: false },
  validation: { notExported: false },
  plugin: [
    'typedoc-plugin-mermaid',
    // Effect 版の `Effect.fn('name')(function* (input) {…})` を、変数ではなく関数として載せる。
    // TypeDoc が関数とみなすのは、初期値が関数そのものの定数だけ。`Effect.fn` の呼び出しは変数になり、
    // 引数も `...args: [input: …]` とまとめて出て、`@param input.email` の説明がどこにも出ない。
    (app) => {
      app.converter.on(Converter.EVENT_RESOLVE_BEGIN, ({ project }) => {
        for (const variable of project.getReflectionsByKind(ReflectionKind.Variable)) {
          const literal = variable.type?.type === 'reflection' ? variable.type.declaration : null
          const signature = literal?.signatures?.[0]
          const args = signature?.parameters?.[0]
          if (!args?.flags.isRest || args.type?.type !== 'tuple') continue
          const [input] = args.type.elements
          if (input?.type === 'namedTupleMember') {
            args.name = input.name
            args.type = input.element
            args.setFlag(ReflectionFlag.Rest, false)
          } else {
            project.removeReflection(args)
          }
          signature.name = variable.name
          signature.comment = variable.comment
          signature.sources = variable.sources
          signature.parent = variable
          variable.signatures = [signature]
          variable.kind = ReflectionKind.Function
          variable.setFlag(ReflectionFlag.Const, false)
          delete variable.comment
          delete variable.defaultValue
          delete literal.signatures
          project.removeReflection(literal)
          delete variable.type
        }
      })
    },
  ],
}
