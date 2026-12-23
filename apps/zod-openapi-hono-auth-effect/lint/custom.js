// この repo 専用の lint ルール集（oxlint の JS plugin。書き方は ESLint のルールと同じ）。
// 設定ファイルの glob では書けない「コードの中身」を見るルールをここに置く。
//
// 1. 契約（Zod スキーマ）を、人と AI が読める形にする
//   schema-pascal-case        スキーマ変数は PascalCase
//   schema-meta               スキーマに説明を付ける（.meta / .describe）
//   schema-readonly           z.object / z.array などの入れ物のスキーマには、入れ子の中まで .readonly() を付ける
//   schema-property-meta      z.object のプロパティにも説明を付ける
//   schema-example            string / number / boolean / enum のスキーマには example を付ける
//   schema-example-type       example はスキーマの型と合わせる
//   schema-example-shape      object の example のキーを、そのスキーマのプロパティと合わせる
//   schema-blank-line         スキーマ宣言の前後に空行を入れる
// 2. 名前と置き場所をそろえる
//   logic-camel-case          スキーマ以外の名前は camelCase（定数は UPPER_SNAKE 可。src/api/** だけに適用）
//   layer-suffix-pascal-case  *UseCase / *Service / *Domain は大文字始まり（import の別名も含む）
//   layer-namespace-alias     層の barrel の別名は <モジュール名><層>（PostService など）にし、使う関数がそのモジュールにあること
// 3. 層と境界を守る（handler → usecase → service、HTTP との境目）
//   no-usecase-to-usecase     usecase から別の usecase を import しない
//   no-service-to-service     service から別の service を import しない
//   domain-only-from-usecases domain を import してよいのは usecase と domain だけ（handler・service・middleware・front からは不可）
//   handler-one-usecase       handler が呼ぶ usecase は 1 つまで
//   effect-run-at-edge        Effect.runPromise / runSync は handler・middleware・api/index.ts だけ
//   handler-response-parse    正常系の c.json(...) は XxxSchema.parse(...) を通す。異常系は parse せず { … } as const で型に任せる（handlers・middleware・api/index.ts）
//   handler-request-valid     handler の入力は const data = c.req.valid('...') の形でだけ受け取る（検証前の値を読まない）
//   service-db-in-try         service の db は Effect.tryPromise の try の中でだけ使う
//   generated-schema-in-handlers  main.tsp から生成したスキーマ（@/api/routes の *Schema）を import してよいのは handler だけ
//   front-no-fetch            画面側で fetch を直接呼ばない（生成した hooks / client 経由）
//   backend-fetch-in-services backend で fetch を呼んでよいのは service だけ
//   service-fetch-options     service の fetch には redirect: 'manual' と signal を必ず渡す
//   front-no-cross-feature    feature どうしで import しない（組み合わせは routes）
//   front-no-interactive-nesting  リンクの中にボタンを入れない
//   front-hover-only-visibility   ホバーでだけ表示する要素を作らない（タッチ端末にはホバーがない）
// 4. domain を純粋関数に保つ（同じ入力なら常に同じ結果を返し、副作用を持たない）
//   domain-import-allowlist   domain が import してよいのは zod と同じ domain のファイルだけ
//   domain-no-nondeterminism  domain で今の時刻・乱数・UUID を作らない（呼ぶたびに答えが変わるため）
//   domain-no-side-effects    domain で I/O（fetch / console / タイマーなど）と async を使わない（モジュールの let / var は no-let / no-var が止める）
//   domain-require-test       domain のファイルには同じ名前の .test.ts を置く
//   domain-input-function-pair  domain のスキーマは、どれか 1 つの関数の <関数名>Input だけ（Input 1 つに関数 1 つ。domain の中で parse しない）
// 5. 値を書き換えない（検証済みの値や返した値を、あとから変更しない）
//   no-let                    let を使わない（再代入しない。値は const と新しい値で作る）
//   no-array-mutation         配列を書き換えるメソッド（push / sort / splice など）を使わない
//   no-property-assignment    オブジェクトのプロパティに代入しない（obj.x = … / delete obj.x）
//   require-as-const          定数表と、backend が返すオブジェクト・配列リテラルに as const を付ける
// 6. 失敗を隠さない（失敗は名前の付いたエラーにし、握りつぶすときは必ずログを出す）
//   no-throw                  backend で throw しない（失敗は return yield* new XxxError(...) で型に出す）
//   effect-return-error       失敗を上げるときは return yield* new XxxError(...) と書く（return を付ける。ジェネレーターの中で Effect.fail で包まない）
//   no-try-catch              backend で try / catch を書かない（失敗は Effect.tryPromise で名前を付ける）
//   match-exhaustive          Match.value(...).pipe(...) は Match.exhaustive で終える。Match.orElse は使わない
//   match-status-order        handler の Match.tag は、返すステータスコードの小さい順に並べる（main.tsp のレスポンスと同じ順）
//   catch-must-log            Effect.catch などで失敗を飲み込むなら、必ずログを出すか別の失敗にする
//   no-empty-string-fallback  「値がない」を空文字で表さない（`?? ''` で先へ渡さない。handlers / usecases / middleware）
// 7. 形を 1 つにそろえる（関数の引数・クラス・型）
//   layer-function-shape      usecase / service / domain の関数（export しない補助関数も）は (input: z.infer<typeof <関数名>Input>) の 1 引数だけ
//   effect-fn                 Effect を返す関数は Effect.fn('<関数名>')(function* …) で書く（Effect.gen を返す関数にしない。.pipe ではなく追加の引数で渡す）
//   effect-generator-style    Effect は yield* と if で書く（.pipe・flatMap・catchTag などでつながない。usecases / services / middleware）
//   no-parse-literal          決まった値（定数）を parse しない（値をそのまま書く）
//   no-class                  backend で class を書かない（errors/ の Schema.TaggedError だけ許す）
//   no-return-type            戻り値の型を書かない（推論に任せる。型述語と、自分を呼ぶ関数だけ許す）
// 8. 説明と図を書く（TSDoc と mermaid の図）
//   require-tsdoc             backend の export 関数に TSDoc を書く（層ごとに @param input. / @returns / @example も）
//   require-sequence-diagram  handler と usecase の TSDoc に mermaid のシーケンス図を書く
//   require-er-diagram        service の TSDoc に mermaid の図を書く（db を触るなら erDiagram）
//   sequence-diagram-calls    usecase のシーケンス図に書いた呼び出しを、実際のコードと合わせる
// 9. テストの形をそろえる
//   e2e-test-in-describe      Playwright のテストとフックは test.describe の中に書く（unit は vitest/require-top-level-describe）

import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/
const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/
const UPPER_SNAKE = /^[A-Z][A-Z0-9_]*$/
const LAYER_SUFFIX = /(UseCase|Service|Domain)$/

// ---------------------------------------------------------------------------
// パスだけで判定する部分（no-usecase-to-usecase）
// ---------------------------------------------------------------------------

const USECASE_MODULE = /(^|[\\/])usecases[\\/][^\\/]+\.tsx?$/
const USECASE_BARREL = /(^|[\\/])usecases[\\/]index\.tsx?$/
const TEST_FILE = /\.test\.tsx?$/
// Effect を実行してよい場所（HTTP との境目）: handlers/、middleware/、src/api/index.ts
const EFFECT_EDGE = /(^|[\\/])api[\\/](handlers[\\/]|middleware[\\/]|index\.tsx?$)/
// 失敗の型（Schema.TaggedError）を置く場所
const ERRORS_MODULE = /(^|[\\/])api[\\/]errors[\\/]/
// import 先が usecase か（同じフォルダの `./x` か、パスに `usecases` を含むもの）。
const USECASE_SPECIFIER = /(^|\/)usecases(\/|$)/

const SERVICE_MODULE = /(^|[\\/])services[\\/][^\\/]+\.tsx?$/
const SERVICE_BARREL = /(^|[\\/])services[\\/]index\.tsx?$/
// import 先が service か（同じフォルダの `./x` か、パスに `services` を含むもの）。
const SERVICE_SPECIFIER = /(^|\/)services(\/|$)/

// domain を import してよい場所（usecases/ と domain/ 自身）
const DOMAIN_IMPORTER = /(^|[\\/])src[\\/]api[\\/](usecases|domain)[\\/]/
// 解決したパスが src/api/domain の中か
const DOMAIN_PATH = /(^|[\\/])src[\\/]api[\\/]domain([\\/]|$)/

// ---------------------------------------------------------------------------
// メソッドチェーンの読み取り
// ---------------------------------------------------------------------------

// `z.string().min(1).meta({...})` のようなチェーンを外側から根まで辿る。
//   calls: 呼ばれたメソッド（外側から順）。例: [meta, min, string]
//   root:  根の識別子名。例: 'z'（根が識別子でなければ null）
function readChain(node) {
  const calls = []
  let current = node
  while (current) {
    if (current.type === 'CallExpression') {
      const { callee } = current
      if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier') {
        calls.push({ name: callee.property.name, args: current.arguments })
      }
      current = callee
    } else if (current.type === 'MemberExpression') {
      current = current.object
    } else {
      break
    }
  }
  const root = current?.type === 'Identifier' ? current.name : null
  return { calls, root }
}

function chainMethodNames(node) {
  return readChain(node).calls.map((call) => call.name)
}

// チェーン上で最初（いちばん外側）に見つかった `.name(...)` の第 1 引数。
function chainCallArgument(node, name) {
  return readChain(node).calls.find((call) => call.name === name)?.args[0] ?? null
}

function asObjectExpression(node) {
  return node?.type === 'ObjectExpression' ? node : null
}

// `{ key: ... }` のプロパティを探す。`'key': ...` のような文字列キーは対象外。
function findProperty(object, key) {
  return (
    object.properties.find(
      (property) =>
        property.type === 'Property' &&
        property.key.type === 'Identifier' &&
        property.key.name === key,
    ) ?? null
  )
}

// `export const X = ...` / `export type X = ...` の export を外す。
function unwrapExport(statement) {
  return statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
}

// ---------------------------------------------------------------------------
// スキーマ定義の判定
// ---------------------------------------------------------------------------

// z から呼んでもスキーマを作らないメソッド。
// `const result = z.safeParse(S, x)` は検証結果なので、スキーマ扱いしない。
const NON_FACTORY = new Set([
  'safeParse',
  'parse',
  'safeParseAsync',
  'parseAsync',
  'decode',
  'encode',
  'safeDecode',
  'safeEncode',
  'flattenError',
  'treeifyError',
  'prettifyError',
  'formatError',
  'toJSONSchema',
  'config',
  'getGlobalConfig',
  'setGlobalConfig',
])

// 既存スキーマから新しいスキーマを作るメソッド（`Base.extend({...})` など）。
const DERIVATION_METHODS = new Set([
  'extend',
  'safeExtend',
  'omit',
  'pick',
  'partial',
  'required',
  'merge',
  'catchall',
  'strict',
  'passthrough',
  'strip',
])

// スキーマ定義の初期化式なら true。次のどちらかで、かつ safeParse などを含まないもの。
//   - z から始まる: `z.object({...})`
//   - PascalCase の変数から派生: `Base.extend({...})`
//     （これを見ないと logic-camel-case が PascalCase の派生スキーマを誤って落とす）
// import 名は見ていない。この repo では z 以外の名前を使わない前提。
function isSchemaInit(init) {
  if (init?.type !== 'CallExpression') return false
  const { calls, root } = readChain(init)
  const names = calls.map((call) => call.name)
  const fromFactory = root === 'z'
  const derived =
    root !== null && PASCAL_CASE.test(root) && names.some((name) => DERIVATION_METHODS.has(name))
  return (fromFactory || derived) && !names.some((name) => NON_FACTORY.has(name))
}

// 文がスキーマ宣言（`const X = z...` / `export const X = z...`）なら true。
function isSchemaStatement(statement) {
  const declaration = unwrapExport(statement)
  if (declaration?.type !== 'VariableDeclaration') return false
  return declaration.declarations.some(
    (declarator) => declarator.id.type === 'Identifier' && isSchemaInit(declarator.init),
  )
}

// z.object の中身 `{...}`。`.readonly()` などが後ろに付いていても拾う。
// 派生スキーマ `Base.extend({...})` では追加したプロパティを中身とみなす。
function objectShape(init) {
  return asObjectExpression(chainCallArgument(init, 'object') ?? chainCallArgument(init, 'extend'))
}

// `{ a: z.string(), ... }` のうち、値がスキーマのプロパティだけを順に渡す。
function eachSchemaProperty(shape, visit) {
  for (const property of shape.properties) {
    if (
      property.type === 'Property' &&
      property.key.type === 'Identifier' &&
      isSchemaInit(property.value)
    ) {
      visit(property)
    }
  }
}

// ---------------------------------------------------------------------------
// 説明（meta）の判定
// ---------------------------------------------------------------------------

const DOC_KEYS = new Set(['description', 'example', 'examples'])

// meta に description / example / examples のどれかがあれば true。
// オブジェクトリテラルでない（変数など）ときは中身を読めないので true にする。
function hasDocKey(node) {
  return (
    node?.type !== 'ObjectExpression' ||
    node.properties.some(
      (property) =>
        property.type === 'Property' &&
        property.key.type === 'Identifier' &&
        DOC_KEYS.has(property.key.name),
    )
  )
}

// スキーマの説明の状態を返す。
//   'ok'         説明あり
//   'missing'    .meta / .describe が無い
//   'empty-meta' meta はあるが description / example / examples が無い
function docStatus(init) {
  const methods = chainMethodNames(init)
  if (methods.includes('describe')) return 'ok'
  if (!methods.includes('meta')) return 'missing'
  return hasDocKey(chainCallArgument(init, 'meta')) ? 'ok' : 'empty-meta'
}

// ---------------------------------------------------------------------------
// example の判定（schema-example / schema-example-type）
// ---------------------------------------------------------------------------

// スキーマの種類ごとのメソッド名。
const KIND_METHODS = {
  object: ['object', 'strictObject', 'looseObject', 'record', 'partialRecord'],
  array: ['array', 'tuple'],
  string: [
    'string',
    'cuid',
    'cuid2',
    'uuid',
    'guid',
    'ulid',
    'nanoid',
    'xid',
    'ksuid',
    'email',
    'url',
    'httpUrl',
    'emoji',
    'base64',
    'base64url',
    'jwt',
    'hex',
    'ipv4',
    'ipv6',
    'cidrv4',
    'cidrv6',
    'hostname',
    'e164',
    'iso',
  ],
  number: ['number', 'int', 'int32', 'uint32', 'float32', 'float64', 'safeInt', 'bigint'],
  boolean: ['boolean'],
  enum: ['enum', 'nativeEnum'],
  literal: ['literal'],
}

// 例をリテラルで書けないもの（File、union など）。これらは example 系ルールの対象外。
const OPAQUE_METHODS = [
  'any',
  'unknown',
  'never',
  'void',
  'null',
  'undefined',
  'nan',
  'symbol',
  'date',
  'file',
  'blob',
  'instanceof',
  'custom',
  'union',
  'discriminatedUnion',
  'intersection',
  'lazy',
  'map',
  'set',
  'promise',
  'function',
  'json',
  'stringbool',
  'templateLiteral',
  'preprocess',
]

// メソッド名 -> 種類（対象外のものは null）。
const KIND_BY_METHOD = new Map([
  ...Object.entries(KIND_METHODS).flatMap(([kind, names]) => names.map((name) => [name, kind])),
  ...OPAQUE_METHODS.map((name) => [name, null]),
])

// スキーマの種類。チェーンを外側から見て、最初に種類が決まるメソッドで判断する。
//   z.string().array()            -> 'array'（string ではない）
//   z.string().brand().optional() -> 'string'
// transform / pipe / codec は出力の型が変わるので判定しない（null）。
function schemaKind(init) {
  const names = chainMethodNames(init)
  if (names.some((name) => ['transform', 'pipe', 'codec'].includes(name))) return null
  const name = names.find((method) => KIND_BY_METHOD.has(method))
  return name === undefined ? null : KIND_BY_METHOD.get(name)
}

// example に書かれた値の種類。変数や関数呼び出しなど読めないものは null。
function exampleKind(node) {
  if (!node) return null
  if (node.type === 'Literal') {
    if (typeof node.value === 'string') return 'string'
    if (typeof node.value === 'number' || typeof node.value === 'bigint') return 'number'
    if (typeof node.value === 'boolean') return 'boolean'
    return null
  }
  // 負の数（-1）は UnaryExpression になる。
  if (node.type === 'UnaryExpression' && node.argument.type === 'Literal') {
    return typeof node.argument.value === 'number' ? 'number' : null
  }
  // `${...}` を含まないテンプレートリテラルはただの文字列。
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0 ? 'string' : null
  if (node.type === 'ArrayExpression') return 'array'
  if (node.type === 'ObjectExpression') return 'object'
  return null
}

// 付いていると、そのプロパティを省略できるメソッド。
const OPTIONAL_METHODS = new Set([
  'optional',
  'exactOptional',
  'nullish',
  'default',
  'prefault',
  'catch',
])

// `z.enum(['a', 'b'])` の候補。配列リテラルで書かれていなければ null。
function enumMembers(init) {
  const argument = chainCallArgument(init, 'enum')
  if (argument?.type !== 'ArrayExpression') return null
  return argument.elements
    .filter((element) => element?.type === 'Literal' && typeof element.value === 'string')
    .map((element) => element.value)
}

function metaObject(init) {
  return asObjectExpression(chainCallArgument(init, 'meta'))
}

// zod のスキーマ宣言と、その z.object のプロパティを順に渡す。
// visit(スキーマの式, 報告する位置, 表示名)
function eachZodSchema(declarator, visit) {
  if (declarator.id.type !== 'Identifier' || !isSchemaInit(declarator.init)) return
  const name = declarator.id.name
  visit(declarator.init, declarator.id, name)
  const shape = objectShape(declarator.init)
  if (shape === null) return
  eachSchemaProperty(shape, (property) => {
    visit(property.value, property.key, `${name}.${property.key.name}`)
  })
}

// ---------------------------------------------------------------------------
// ノードの位置
// ---------------------------------------------------------------------------

// a の範囲が b の範囲の中にあるか。
function within(a, b) {
  return a.range[0] >= b.range[0] && a.range[1] <= b.range[1]
}

// yield* と if で書けるのに、式をつないで書くことになる Effect のメソッド（effect-generator-style）。
const EFFECT_COMBINATORS = new Set([
  'tap',
  'tapError',
  'tapErrorTag',
  'flatMap',
  'andThen',
  'map',
  'mapError',
  'as',
  'zip',
  'zipWith',
  'zipLeft',
  'zipRight',
  'orElse',
  'orElseSucceed',
  'match',
  'matchEffect',
  'catchTag',
  'catchTags',
])

// `Effect.xxx` の xxx を返す（そうでなければ null）。
function effectMethod(callee) {
  if (
    callee?.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'Effect' &&
    callee.property.type === 'Identifier'
  ) {
    return callee.property.name
  }
  return null
}

// export 文の直前にある TSDoc（/** … */）の本文を返す。なければ null。
// 直前のコメントが普通の /* … */ のときに、もっと前にある別の関数の TSDoc を拾わないよう、
// 見つけた /** が閉じる位置が、ちょうど export 文の直前であることを確かめる。
function leadingTsdoc(context, node) {
  const before = context.sourceCode.text.slice(0, node.range[0]).trimEnd()
  if (!before.endsWith('*/')) return null
  const open = before.lastIndexOf('/**')
  if (open === -1) return null
  if (before.indexOf('*/', open + 3) !== before.length - 2) return null
  return before.slice(open)
}

// `Effect.fn('name')(function* (input) { … }, ...追加の引数)` を読む。Effect.fn の呼び出しでなければ null。
//   name:   'name'（文字列リテラルで書かれていないとき・名前なしの形のときは null）
//   named:  名前の引数のノード。`Effect.fn(function* …)` / `Effect.fnUntraced(function* …)` のように名前がなければ null
//   fn:     本体の関数ノード（function* かアロー関数）
//   extras: 本体の後ろに渡した追加の引数（Effect.annotateLogs(...) など）
function readEffectFn(node) {
  if (node?.type !== 'CallExpression') return null
  const callee = node.callee
  const isFunction = (candidate) =>
    candidate?.type === 'FunctionExpression' || candidate?.type === 'ArrowFunctionExpression'
  // Effect.fn('name')(function* …, ...extras)
  if (callee.type === 'CallExpression' && effectMethod(callee.callee) === 'fn') {
    const named = callee.arguments[0] ?? null
    const [fn, ...extras] = node.arguments
    if (!isFunction(fn)) return null
    return {
      name: named?.type === 'Literal' && typeof named.value === 'string' ? named.value : null,
      named,
      fn,
      extras,
    }
  }
  // Effect.fn(function* …, ...extras) / Effect.fnUntraced(function* …, ...extras)
  const method = effectMethod(callee)
  if (method === 'fn' || method === 'fnUntraced') {
    const [fn, ...extras] = node.arguments
    if (!isFunction(fn)) return null
    return { name: null, named: null, fn, extras }
  }
  return null
}

// 変数の初期化式が関数なら、その関数ノードを返す（そうでなければ null）。
//   (input) => … / function (input) { … }           -> その関数
//   Effect.fn('name')(function* (input) { … }, …)  -> 本体の function*
function functionOf(init) {
  if (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression') return init
  return readEffectFn(init)?.fn ?? null
}

// export している関数（function 宣言か、関数・Effect.fn を入れた const）の名前と、export 文のノード、引数を返す。
// 型注釈の付いた const（`export const handler: RouteHandler<…> = …`）も関数として扱う。
function exportedFunctions(node) {
  const declaration = node.declaration
  if (declaration?.type === 'FunctionDeclaration' && declaration.id)
    return [{ name: declaration.id.name, node, params: declaration.params }]
  if (declaration?.type === 'VariableDeclaration') {
    return declaration.declarations
      .filter(
        (d) => d.id.type === 'Identifier' && (functionOf(d.init) !== null || d.id.typeAnnotation),
      )
      .map((d) => ({ name: d.id.name, node, params: functionOf(d.init)?.params ?? [] }))
  }
  return []
}

// 2 つの文の間に空行があれば true。
// 行番号の差では判定できない（間にコメント行があっても差が 2 になる）ので、実際の文字列を見る。
function hasBlankLineBetween(text, previous, current) {
  const [, from] = previous.range
  const [to] = current.range
  if (to <= from) return true
  // 先頭は previous の行の残り、末尾は current の行頭なので、その間の行だけを見る。
  const lines = text.slice(from, to).split('\n').slice(1, -1)
  return lines.some((line) => line.trim() === '')
}

// ---------------------------------------------------------------------------
// ルール
// ---------------------------------------------------------------------------

const plugin = {
  meta: { name: 'custom' },
  rules: {
    // =========================================================================
    // 1. 契約（Zod スキーマ）を、人と AI が読める形にする
    // =========================================================================

    // 目的: スキーマとふつうの変数を名前で見分けられるようにする。スキーマは「形」の名前なので型と同じ PascalCase。
    //   NG: const userSchema = z.object({ name: z.string() })
    //   OK: const User = z.object({ name: z.string() })
    'schema-pascal-case': {
      meta: { docs: { description: 'zod schemas must be PascalCase' } },
      create(context) {
        return {
          VariableDeclarator(node) {
            if (node.id.type !== 'Identifier' || !isSchemaInit(node.init)) return
            if (PASCAL_CASE.test(node.id.name)) return
            context.report({
              node: node.id,
              message: `Schema \`${node.id.name}\` must be PascalCase (zod schemas are values that name a shape).`,
            })
          },
        }
      },
    },

    // 目的: スキーマに説明を付けさせる。説明は生成ドキュメントにそのまま出る。
    //   NG: const UserId = z.string()
    //   OK: const UserId = z.string().meta({ description: 'ユーザー ID', example: 'u_1' })
    // .meta({}) のように中身が空なら NG（description / example / examples のどれかが必要）。
    'schema-meta': {
      meta: { docs: { description: 'zod schemas must carry meta/example documentation' } },
      create(context) {
        return {
          VariableDeclarator(node) {
            if (node.id.type !== 'Identifier' || !isSchemaInit(node.init)) return
            const status = docStatus(node.init)
            if (status === 'ok') return
            const name = node.id.name
            const messages = {
              missing: `Schema \`${name}\` must document itself: chain \`.meta({ description, example })\` or \`.describe(...)\`.`,
              'empty-meta': `Schema \`${name}\`'s .meta() must contain \`description\`, \`example\` or \`examples\`.`,
            }
            context.report({ node: node.id, message: messages[status] })
          },
        }
      },
    },

    // 目的: 検証を通った値を、あとから書き換えられないようにする。
    //       z.object / z.array などの入れ物のスキーマに .readonly() を付けると、parse の結果が Readonly 型になる。
    //       .readonly() は浅い（1 段だけ）ので、入れ子の object / array にもそれぞれ付ける。
    //   NG: const UserSchema = z.object({ name: z.string() })
    //   NG: const UsersSchema = z.array(z.object({ name: z.string() })).readonly()   // 中の z.object にない
    //   OK: const UsersSchema = z.array(z.object({ name: z.string() }).readonly()).readonly()
    //   OK: const UserIdSchema = z.string().meta({ description: 'ユーザー ID' })   // 入れ物ではないので不要
    'schema-readonly': {
      meta: {
        docs: { description: 'zod container schemas must chain .readonly() at every level' },
      },
      create(context) {
        const CONTAINERS = new Set([
          'object',
          'strictObject',
          'looseObject',
          'array',
          'tuple',
          'record',
          'map',
          'set',
        ])
        // `z.object(...)` から外側へ、続けて呼ばれているメソッド名を集める（`.readonly().meta(...)` -> [readonly, meta]）
        function chainedMethods(node) {
          const parent = node.parent
          if (
            parent?.type !== 'MemberExpression' ||
            parent.object !== node ||
            parent.property.type !== 'Identifier' ||
            parent.parent?.type !== 'CallExpression' ||
            parent.parent.callee !== parent
          ) {
            return []
          }
          return [parent.property.name, ...chainedMethods(parent.parent)]
        }
        return {
          CallExpression(node) {
            const { callee } = node
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.object.type !== 'Identifier' ||
              callee.object.name !== 'z' ||
              callee.property.type !== 'Identifier' ||
              !CONTAINERS.has(callee.property.name)
            ) {
              return
            }
            if (chainedMethods(node).includes('readonly')) return
            context.report({
              node: callee.property,
              message: `\`z.${callee.property.name}()\` must chain \`.readonly()\`, so the parsed value is typed Readonly and cannot be modified after validation. \`.readonly()\` is shallow: add it to every nested object / array as well.`,
            })
          },
        }
      },
    },

    // 目的: z.object の各プロパティにも説明を付けさせる。生成ドキュメントで読者が見るのはプロパティ。
    //   NG: const User = z.object({ name: z.string() })
    //   OK: const User = z.object({
    //         name: z.string().meta({ description: '表示名', example: 'Taro' }),
    //       })
    'schema-property-meta': {
      meta: { docs: { description: 'object schema properties document themselves' } },
      create(context) {
        return {
          VariableDeclarator(node) {
            if (node.id.type !== 'Identifier' || !isSchemaInit(node.init)) return
            const shape = objectShape(node.init)
            if (shape === null) return
            eachSchemaProperty(shape, (property) => {
              if (docStatus(property.value) === 'ok') return
              context.report({
                node: property.key,
                message: `Property \`${property.key.name}\` of \`${node.id.name}\` must document itself: chain \`.meta({ description, example })\` or \`.describe(...)\` onto it. The property is what the reader of the generated docs actually sees.`,
              })
            })
          },
        }
      },
    },

    // 目的: 実際の値の例を必ず見せる。説明だけでは、どんな値を送ればよいか分からない。
    //   NG: feed: z.string().meta({ description: 'フィード名' })
    //   OK: feed: z.string().meta({ description: 'フィード名', example: 'tech' })
    // 対象は string / number / boolean / enum だけ。object / array は中のプロパティ側で例を書く。
    'schema-example': {
      meta: { docs: { description: 'schemas show a concrete example value' } },
      create(context) {
        return {
          VariableDeclarator(node) {
            eachZodSchema(node, (init, reportNode, label) => {
              const kind = schemaKind(init)
              if (!['string', 'number', 'boolean', 'enum'].includes(kind)) return
              // .meta() が無いときは schema-meta / schema-property-meta が報告する。
              const meta = metaObject(init)
              if (meta === null) return
              if (findProperty(meta, 'example') || findProperty(meta, 'examples')) return
              context.report({
                node: reportNode,
                message: `\`${label}\` must show a value: add \`example\` (or \`examples\`) to its .meta(). A description alone leaves the reader guessing what a real value looks like — write the value they would actually send.`,
              })
            })
          },
        }
      },
    },

    // 目的: 型と合わない example を防ぐ。間違った例は、例が無いより読者を混乱させる。
    //   NG: tags: z.array(z.string()).meta({ example: 'news' })
    //   NG: status: z.enum(['draft', 'published']).meta({ example: 'deleted' })
    //   OK: tags: z.array(z.string()).meta({ example: ['news'] })
    // 変数や関数呼び出しの example など、静的に読めないものは見ない。
    'schema-example-type': {
      meta: { docs: { description: 'the example matches the schema it documents' } },
      create(context) {
        return {
          VariableDeclarator(node) {
            eachZodSchema(node, (init, _reportNode, label) => {
              const meta = metaObject(init)
              if (meta === null) return
              const example = findProperty(meta, 'example')
              if (example === null) return
              const kind = schemaKind(init)
              const written = exampleKind(example.value)
              // どちらかが読めないとき・literal のときは何も言わない。
              if (kind === null || written === null || kind === 'literal') return
              if (kind === 'enum') {
                if (written !== 'string') {
                  context.report({
                    node: example.value,
                    message: `\`${label}\` is an enum but its example is a ${written}. Write one of the members.`,
                  })
                  return
                }
                const members = enumMembers(init)
                if (members !== null && !members.includes(example.value.value)) {
                  context.report({
                    node: example.value,
                    message: `\`${label}\`'s example '${example.value.value}' is not one of [${members.join(', ')}].`,
                  })
                }
                return
              }
              if (kind !== written) {
                context.report({
                  node: example.value,
                  message: `\`${label}\` is a ${kind} schema but its example is a ${written}. An example that cannot parse against its own schema is worse than none — it teaches the reader the wrong shape.`,
                })
              }
            })
          },
        }
      },
    },

    // 目的: object の example を、そのスキーマのプロパティと合わせる。プロパティを足した・形を変えたときに、
    //       example だけ古いまま残るのを防ぐ（古い例は、読む人に前の形を教えてしまう）。
    //   NG: z.object({ ip: z.string(), userAgent: z.string().nullable() }).meta({ example: { ip: '203.0.113.1' } })   // userAgent がない
    //   NG: z.object({ code: z.object({ kind: … }) }).meta({ example: { code: '123456' } })                            // 形が違う
    //   NG: z.object({ ip: z.string() }).meta({ example: { ip: '203.0.113.1', port: 443 } })                           // port はスキーマにない
    //   OK: example のキーがプロパティと同じ（省略できるプロパティは書かなくてよい）
    // スプレッドや変数など、静的に読めないものは見ない。日付・File・union など、種類を決められないプロパティも見ない。
    'schema-example-shape': {
      meta: { docs: { description: 'an object example has the same properties as its schema' } },
      create(context) {
        return {
          VariableDeclarator(node) {
            eachZodSchema(node, (init, _reportNode, label) => {
              if (schemaKind(init) !== 'object') return
              const shape = asObjectExpression(chainCallArgument(init, 'object'))
              const example = asObjectExpression(
                (metaObject(init) && findProperty(metaObject(init), 'example'))?.value,
              )
              if (shape === null || example === null) return
              const readable = (object) =>
                object.properties.every(
                  (property) => property.type === 'Property' && property.key.type === 'Identifier',
                )
              if (!readable(shape) || !readable(example)) return
              for (const property of shape.properties) {
                const written = findProperty(example, property.key.name)
                const names = chainMethodNames(property.value)
                const kind = isSchemaInit(property.value) ? schemaKind(property.value) : null
                if (written === null) {
                  // 省略できるプロパティと、リテラルで例を書けないもの（File・AbortSignal・undefined との union など）は求めない。
                  if (kind === null || names.some((name) => OPTIONAL_METHODS.has(name))) continue
                  context.report({
                    node: example,
                    message: `\`${label}\`'s example has no \`${property.key.name}\`, but the schema requires it. Add it to the example (an example that cannot parse against its own schema teaches the reader the old shape).`,
                  })
                  continue
                }
                const writtenKind = exampleKind(written.value)
                if (kind === null || writtenKind === null || kind === 'literal') continue
                if (kind === 'enum' ? writtenKind !== 'string' : kind !== writtenKind) {
                  context.report({
                    node: written.value,
                    message: `\`${label}.${property.key.name}\` is a ${kind} schema but the example writes a ${writtenKind}. Update the example to the current shape.`,
                  })
                }
              }
              for (const property of example.properties) {
                if (findProperty(shape, property.key.name) !== null) continue
                context.report({
                  node: property.key,
                  message: `\`${label}\`'s example has \`${property.key.name}\`, which is not a property of the schema. Remove it or rename it to the current property.`,
                })
              }
            })
          },
        }
      },
    },

    // 目的: スキーマ同士の境目を見やすくする。続けて書くと .meta(...) の行がつながって区切りが分からない。
    //   NG: const UserId = z.string().meta({ example: 'u_1' })
    //       const UserName = z.string().meta({ example: 'Taro' })
    //   OK: 上の 2 行の間に空行を 1 行入れる
    // 直後の `type User = z.infer<typeof User>` はスキーマとセットなので空行なしでよい。
    // コメント行だけでは区切りにならない（空行が必要）。
    'schema-blank-line': {
      meta: { docs: { description: 'schema declarations are separated by a blank line' } },
      create(context) {
        return {
          Program(node) {
            const text = context.sourceCode.text
            const body = node.body ?? []
            for (let index = 1; index < body.length; index++) {
              const previous = body[index - 1]
              const current = body[index]
              if (!isSchemaStatement(previous) && !isSchemaStatement(current)) continue
              // 直後の `type X = z.infer<typeof X>` はスキーマとセットなので空行なしでよい
              if (unwrapExport(current)?.type === 'TSTypeAliasDeclaration') continue
              if (hasBlankLineBetween(text, previous, current)) continue
              context.report({
                node: current,
                message:
                  'Put a blank line between schema declarations. Chained schemas run together into one wall of `.meta(...)` lines, and the reader cannot see where one shape ends and the next begins.',
              })
            }
          },
        }
      },
    },

    // =========================================================================
    // 2. 名前と置き場所をそろえる
    // =========================================================================

    // 目的: スキーマ以外の変数・関数の名前を camelCase にそろえる。PascalCase はスキーマ（形）の印として残す。
    //   NG: const BadName = 1
    //   NG: function CreateUser() {}
    //   OK: const userName = 'Taro' / function createUser() {} / const MAX_SIZE = 10（定数）
    // *UseCase などの名前は layer-suffix-pascal-case に任せる。
    'logic-camel-case': {
      meta: { docs: { description: 'application logic must be camelCase' } },
      create(context) {
        function check(id) {
          if (LAYER_SUFFIX.test(id.name)) return
          if (CAMEL_CASE.test(id.name) || UPPER_SNAKE.test(id.name)) return
          context.report({
            node: id,
            message: `\`${id.name}\` must be camelCase (application logic) or UPPER_SNAKE (constants).`,
          })
        }
        return {
          VariableDeclarator(node) {
            if (node.id.type === 'Identifier' && !isSchemaInit(node.init)) check(node.id)
          },
          FunctionDeclaration(node) {
            if (node.id) check(node.id)
          },
        }
      },
    },

    // 目的: 層の名前（*UseCase / *Service / *Domain）の書き方をそろえ、層の実体だとひと目で分かるようにする。
    //   NG: const todoService = { ... }
    //   OK: const TodoService = { ... }
    'layer-suffix-pascal-case': {
      meta: { docs: { description: '*UseCase/*Service/*Domain names start uppercase' } },
      create(context) {
        function check(id) {
          if (!LAYER_SUFFIX.test(id.name) || /^[A-Z]/.test(id.name)) return
          context.report({
            node: id,
            message: `\`${id.name}\` ends with a layer suffix and must start with an uppercase letter.`,
          })
        }
        return {
          VariableDeclarator(node) {
            if (node.id.type === 'Identifier') check(node.id)
          },
          FunctionDeclaration(node) {
            if (node.id) check(node.id)
          },
          ClassDeclaration(node) {
            if (node.id) check(node.id)
          },
          // `import * as postService from '@/api/services'` のような import の別名も見る
          ImportNamespaceSpecifier(node) {
            check(node.local)
          },
          ImportSpecifier(node) {
            check(node.local)
          },
          ImportDefaultSpecifier(node) {
            check(node.local)
          },
        }
      },
    },

    // 目的: 層の barrel（@/api/services など）の別名を、関数が実際にあるモジュールの名前にする。
    //       別名は「どのモジュールの関数か」を読み手に伝えるためのものなので、ずれていると嘘になる。
    //   NG: import * as Services from '@/api/services'            （モジュール名がない）
    //   NG: AuthService.createFollow(...)                         （createFollow は services/users.ts にある）
    //   OK: import * as UserService from '@/api/services' → UserService.createFollow(...)
    //   別名 <Name><層> は src/api/<層>/<name>.ts か <name>s.ts に対応する（PostService → services/posts.ts）。
    'layer-namespace-alias': {
      meta: {
        docs: {
          description: 'layer barrel aliases must name the module that defines the function',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename)) return {}
        const apiRoot = /^(.*[\\/]src[\\/]api)[\\/]/.exec(filename)?.[1]
        if (apiRoot === undefined) return {}
        const aliases = new Map()
        return {
          ImportDeclaration(node) {
            const layer = LAYER_BARRELS.find((barrel) => barrel.specifier === node.source.value)
            if (layer === undefined) return
            for (const specifier of node.specifiers) {
              if (specifier.type !== 'ImportNamespaceSpecifier') continue
              const name = specifier.local.name
              if (!name.endsWith(layer.suffix) || name === layer.suffix) {
                context.report({
                  node: specifier,
                  message: `Name the alias after the module: \`import * as <Module>${layer.suffix} from '${layer.specifier}'\` (e.g. \`Post${layer.suffix}\` for src/api/${layer.dir}/posts.ts).`,
                })
                continue
              }
              const base = name.slice(0, -layer.suffix.length)
              const stem = base.charAt(0).toLowerCase() + base.slice(1)
              const file = [stem, `${stem}s`]
                .map((candidate) => resolve(apiRoot, layer.dir, `${candidate}.ts`))
                .find((candidate) => existsSync(candidate))
              if (file === undefined) {
                context.report({
                  node: specifier,
                  message: `\`${name}\` does not match a module: expected src/api/${layer.dir}/${stem}.ts or ${stem}s.ts.`,
                })
                continue
              }
              aliases.set(name, file)
            }
          },
          MemberExpression(node) {
            if (
              node.computed ||
              node.object.type !== 'Identifier' ||
              node.property.type !== 'Identifier'
            )
              return
            const file = aliases.get(node.object.name)
            if (file === undefined || moduleExports(file).has(node.property.name)) return
            context.report({
              node,
              message: `\`${node.object.name}.${node.property.name}\` is not exported from ${relative(dirname(dirname(apiRoot)), file)}. Import it under the alias of the module that defines it.`,
            })
          },
        }
      },
    },

    // =========================================================================
    // 3. 層と境界を守る（handler → usecase → service、HTTP との境目）
    // =========================================================================

    // 目的: usecase どうしの依存を防ぐ。呼び合うと循環しやすく、片方を読むのにもう片方も読む羽目になる。
    //   NG: // src/api/usecases/create-user.ts
    //       import { getUser } from './get-user'
    //   OK: import * as UserService from '@/api/services'（共通部分は service / domain に移す）
    // usecases/index.ts（まとめて export するだけ）とテストは対象外。
    'no-usecase-to-usecase': {
      meta: { docs: { description: 'a usecase may not depend on another usecase' } },
      create(context) {
        // usecases/ 直下のモジュールだけを見る（index.ts とテストは除く）
        const filename = context.filename
        if (
          !USECASE_MODULE.test(filename) ||
          USECASE_BARREL.test(filename) ||
          TEST_FILE.test(filename)
        ) {
          return {}
        }
        function check(node) {
          const source = node.source?.value
          if (typeof source !== 'string') return
          if (!source.startsWith('./') && !USECASE_SPECIFIER.test(source)) return
          context.report({
            node: node.source,
            message: `A usecase may not import another usecase (\`${source}\`). Usecases sit side by side, each one owning a request end to end: let two of them call each other and the layer stops being a layer - a cycle through the barrel, and no way to read one without reading the other. Inline the few lines you need at the call site, or push the shared part down into a service (I/O) or domain (a pure decision).`,
          })
        }
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
        }
      },
    },

    // 目的: service どうしで呼び合わせない。service は「1 つの I/O（テーブル・R2・JWT など）を触る部品」で、
    //       組み合わせるのは usecase の役目。service が別の service を呼ぶと、usecase を読んでも何が起きるか分からなくなる。
    //   NG: services/posts.ts で import { readUser } from './users'
    //   NG: services/posts.ts で import * as UserService from '@/api/services'
    //   OK: usecases/posts.ts で PostService と UserService を順に呼ぶ
    'no-service-to-service': {
      meta: { docs: { description: 'a service may not depend on another service' } },
      create(context) {
        // services/ 直下のモジュールだけを見る（index.ts とテストは除く）
        const filename = context.filename
        if (
          !SERVICE_MODULE.test(filename) ||
          SERVICE_BARREL.test(filename) ||
          TEST_FILE.test(filename)
        )
          return {}
        function check(node) {
          const source = node.source?.value
          if (typeof source !== 'string') return
          if (!source.startsWith('./') && !SERVICE_SPECIFIER.test(source)) return
          context.report({
            node: node.source,
            message: `A service may not import another service (\`${source}\`). Each service touches one piece of I/O; combining them is the usecase's job. Call both services from the usecase instead, so reading the usecase shows everything that happens.`,
          })
        }
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
        }
      },
    },

    // 目的: domain（純粋な判断）を使うのは usecase だけにする。判断がどこで行われるかを usecase の 1 か所に集める。
    //       handler・service・middleware・front から domain を呼ぶと、判断が層の外に漏れ出す。
    //       front は API の結果（生成した hooks の型）だけを使い、判断はサーバーに任せる。
    //   NG: handlers/posts.ts / services/posts.ts / middleware/index.ts で import * as PostDomain from '@/api/domain'
    //   NG: features/posts/Post.tsx で import { makePost } from '@/api/domain'（import type も不可）
    //   OK: usecases/posts.ts で import * as PostDomain from '@/api/domain'
    //   OK: domain/post.ts で import * as UserDomain from './user'
    // 相対パス（../domain など）も解決して判定する。テストは対象外。
    'domain-only-from-usecases': {
      meta: { docs: { description: 'only usecases (and domain itself) may import domain' } },
      create(context) {
        const filename = context.filename
        if (DOMAIN_IMPORTER.test(filename) || TEST_FILE.test(filename)) return {}
        const srcRoot = /^(.*[\\/]src)[\\/]/.exec(filename)?.[1]
        function resolveSpecifier(source) {
          if (source.startsWith('.')) return resolve(dirname(filename), source)
          if (source.startsWith('@/') && srcRoot) return resolve(srcRoot, source.slice(2))
          return undefined
        }
        function check(node) {
          const source = node.source?.value
          if (typeof source !== 'string') return
          const resolved = resolveSpecifier(source)
          if (resolved === undefined || !DOMAIN_PATH.test(resolved)) return
          context.report({
            node: node.source,
            message: `Only usecases may import domain (\`${source}\`). Domain holds the pure decisions, and the usecase is the one place that applies them: handlers translate HTTP, services do I/O, and the frontend only uses the API's results. Move the call into the usecase.`,
          })
        }
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
          ImportExpression(node) {
            if (node.source.type === 'Literal') check(node)
          },
        }
      },
    },

    // 目的: handler が呼ぶ usecase を 1 つまでにする。1 リクエスト = usecase 1 つ、を上から読めば分かるようにする。
    //       handler で usecase を組み合わせ始めると、判断が handler に漏れ出す。組み合わせは usecase の中で書く。
    //   NG: const user = await UserUseCase.readUser(...); const posts = await PostUseCase.readPosts(...)
    //   OK: return Effect.runPromise(Effect.matchEffect(PostUseCase.readPosts({ ... }), { ... }))
    // usecase を呼ばない handler（ログアウトで Cookie を消すだけ、など）は許す。
    'handler-one-usecase': {
      meta: { docs: { description: 'a handler may call at most one usecase' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const handlers = []
        return {
          ExportNamedDeclaration(node) {
            if (node.declaration?.type !== 'VariableDeclaration') return
            for (const declarator of node.declaration.declarations) {
              if (declarator.init) handlers.push({ declarator, calls: new Set() })
            }
          },
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.object.type !== 'Identifier' ||
              !callee.object.name.endsWith('UseCase') ||
              callee.property.type !== 'Identifier'
            ) {
              return
            }
            const name = `${callee.object.name}.${callee.property.name}`
            for (const handler of handlers)
              if (within(node, handler.declarator)) handler.calls.add(name)
          },
          'Program:exit'() {
            for (const { declarator, calls } of handlers) {
              if (calls.size <= 1) continue
              context.report({
                node: declarator.id,
                message: `This handler calls ${calls.size} usecases (${[...calls].join(', ')}). One request is one usecase: combine them inside a single usecase so the handler only maps its result to HTTP.`,
              })
            }
          },
        }
      },
    },

    // 目的: 「値がない」を空文字で表さない。空文字にして先へ渡すと、受け取った側が「空文字なら失敗するはず」に
    //       頼ることになり、ないときの扱いがコードから読めなくなる。
    //   NG: createTotpSetup({ mfaToken: getCookie(c, 'mfa') ?? '' })   // 空文字は検証に失敗する、に頼っている
    //   OK: ミドルウェアで確かめ、ないときはそこで 401 にする。usecase には確かめ済みの値（userId）だけを渡す
    //   OK: getCookie(c, 'refresh') ?? null                              // 受け取る側が null を型で扱う
    // 設定で handlers / usecases / middleware だけに有効にする（HTML やヘッダーの文字列を扱う domain / services は対象外）。
    'no-empty-string-fallback': {
      meta: { docs: { description: 'do not turn a missing value into an empty string' } },
      create(context) {
        return {
          LogicalExpression(node) {
            if (node.operator !== '??') return
            if (node.right.type !== 'Literal' || node.right.value !== '') return
            context.report({
              node: node.right,
              message:
                "Do not replace a missing value with `''`. Check for it where it enters (middleware / handler) and fail there, or pass `null` so the receiver handles it by type. An empty string hides the missing case behind whatever the receiver happens to do with it.",
            })
          },
        }
      },
    },

    // 目的: Effect を、async / await と同じ読み方（Effect.fn の function* の中で yield* と if）で書かせる。
    //       tap / flatMap / map / catchTag などをつなぐ書き方と `.pipe(...)` は、上から順に読めず、分岐が式の中に隠れる。
    //   NG: Effect.succeed(key).pipe(Effect.tap((key) => upload(key)), Effect.tapError(() => cleanup()))
    //   NG: read().pipe(Effect.catch((error) => Effect.logError('x', error.cause)))          // .pipe でつないでいる
    //   NG: Effect.fn('createUser')(function* (input) { … }, Effect.catchTag('UniqueConstraintError', () => …))
    //   OK: const result = yield* Effect.result(read())
    //       if (Result.isFailure(result)) { yield* Effect.logError('x', result.failure.cause); return null }
    //   OK: z.string().trim().pipe(z.email())   // zod の .pipe は Effect の処理を渡さないので対象外
    // 設定で usecases / services / middleware だけに有効にする（handler は matchEffect と Match.value(...).pipe(...) で応答に変える）。
    'effect-generator-style': {
      meta: {
        docs: { description: 'write Effect with yield* in Effect.fn, not combinators or .pipe' },
      },
      create(context) {
        // `.pipe(...)` に渡した引数が Effect の処理（`Effect.as(...)` / `Effect.asVoid` など）か。
        // zod の `.pipe(z.email())` は Effect の処理を渡さないので、対象にならない。
        function isEffectStep(argument) {
          const target = argument?.type === 'CallExpression' ? argument.callee : argument
          return effectMethod(target) !== null
        }
        return {
          CallExpression(node) {
            const method = effectMethod(node.callee)
            if (method !== null && EFFECT_COMBINATORS.has(method)) {
              context.report({
                node: node.callee,
                message: `Do not use \`Effect.${method}\`. Write the steps in \`Effect.fn('name')(function* (input) { ... })\` with \`yield*\` and plain \`if\` (to branch on failure: \`const r = yield* Effect.result(...)\` then \`if (Result.isFailure(r))\`), so the code reads top to bottom like async / await.`,
              })
              return
            }
            const callee = node.callee
            if (
              callee.type === 'MemberExpression' &&
              !callee.computed &&
              callee.property.type === 'Identifier' &&
              callee.property.name === 'pipe' &&
              node.arguments.some(isEffectStep)
            ) {
              context.report({
                node: callee.property,
                message:
                  'Do not chain Effects with `.pipe(...)`. Take the result with `yield*` and go on with plain statements (to branch on failure: `const r = yield* Effect.result(...)` then `if (Result.isFailure(r))`), so the code reads top to bottom like async / await.',
              })
            }
          },
        }
      },
    },

    // 目的: Effect を実行する（runPromise / runSync）のは、HTTP との境目だけにする。
    //       usecase や service の中で実行すると、失敗が型に乗らないまま途中で外に出てしまう。
    //   NG: usecases/posts.ts で const post = await Effect.runPromise(PostService.readPost(...))
    //   OK: usecases/posts.ts で const post = yield* PostService.readPost(...)
    //   OK: handlers/posts.ts で return Effect.runPromise(Effect.matchEffect(...))
    // 許す場所: handlers/、middleware/、api/index.ts（app.onError のログ）。テストも対象外。
    'effect-run-at-edge': {
      meta: {
        docs: {
          description: 'run Effects only at the HTTP edge (handlers, middleware, api/index.ts)',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename) || EFFECT_EDGE.test(filename)) return {}
        return {
          CallExpression(node) {
            const method = effectMethod(node.callee)
            if (method?.startsWith('run')) {
              context.report({
                node,
                message: `\`Effect.${method}\` outside the HTTP edge. Return the Effect and compose it with \`yield*\`; only handlers, middleware and api/index.ts run Effects, so every failure stays in the type until a handler maps it to a status.`,
              })
            }
          },
        }
      },
    },

    // 目的: 返す JSON の書き方を、正常系と異常系で 1 つずつにそろえる。
    //       正常系は usecase の値を返すので、契約（main.tsp から生成したスキーマ）で parse して検証する。
    //       parse を省くと、契約とずれた JSON がそのまま外に出る。ずれていれば parse が投げ、app.onError が 500 にする。
    //       異常系（problem）は定数から組み立てるので parse せず、`{ … } as const` にして route の型で検査する。
    //   NG: return c.json(post, 200)
    //   NG: return c.json(NotFoundProblemSchema.parse({ … }), 404)
    //   NG: return c.json({ type: '/problems/not-found', … }, 404)   // as const がない
    //   NG: const body = NotFoundProblemSchema.parse({ … })          // どこに書いても problem は parse しない
    //   OK: return c.json(PostSchema.parse(post), 200)
    //   OK: return c.json(getRoute.responses[200].content['application/json'].schema.parse(body), 200)  // 名前のないスキーマ
    //   OK: return c.json({ type: '/problems/not-found', … } as const, 404)
    // 設定で handlers / middleware / api/index.ts に有効にする。
    'handler-response-parse': {
      meta: {
        docs: {
          description:
            'success responses are parsed with a generated schema; problem responses are `{ … } as const`',
        },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        // XxxSchema.parse(...) か、route の中のスキーマ（getRoute.responses[200].content[...].schema.parse(...)）
        function isSchemaParse(node) {
          if (
            node?.type !== 'CallExpression' ||
            node.callee.type !== 'MemberExpression' ||
            node.callee.computed ||
            node.callee.property.type !== 'Identifier' ||
            node.callee.property.name !== 'parse'
          ) {
            return false
          }
          const target = node.callee.object
          if (target.type === 'Identifier') return target.name.endsWith('Schema')
          return (
            target.type === 'MemberExpression' &&
            !target.computed &&
            target.property.type === 'Identifier' &&
            target.property.name === 'schema'
          )
        }
        // `{ … } as const`
        function isConstObject(node) {
          return (
            node?.type === 'TSAsExpression' &&
            node.expression.type === 'ObjectExpression' &&
            node.typeAnnotation.type === 'TSTypeReference' &&
            node.typeAnnotation.typeName.type === 'Identifier' &&
            node.typeAnnotation.typeName.name === 'const'
          )
        }
        return {
          CallExpression(node) {
            const callee = node.callee
            // XxxProblemSchema.parse(...) は、c.json の中でなくても報告する（変数に入れてから返す形も止める）
            if (
              callee.type === 'MemberExpression' &&
              !callee.computed &&
              callee.object.type === 'Identifier' &&
              callee.object.name.endsWith('ProblemSchema') &&
              callee.property.type === 'Identifier' &&
              callee.property.name === 'parse'
            ) {
              context.report({
                node,
                message:
                  'Do not parse problem bodies. They are built from constants, so write them as `{ ... } as const`: the route types check them against the contract at compile time.',
              })
              return
            }
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.object.type !== 'Identifier' ||
              callee.object.name !== 'c' ||
              callee.property.type !== 'Identifier' ||
              callee.property.name !== 'json'
            ) {
              return
            }
            // ステータス（第 2 引数）が 300 以上の数値なら異常系。省略は 200。数値で書かれていなければ正常系として扱う
            const status = node.arguments[1]
            const isError =
              status?.type === 'Literal' && typeof status.value === 'number' && status.value >= 300
            const parsed = isSchemaParse(node.arguments[0])
            if (isError) {
              // XxxProblemSchema.parse は上で報告済み
              if (isConstObject(node.arguments[0]) || parsed) return
              context.report({
                node: node.arguments[0] ?? node,
                message:
                  'Write the problem body as an object literal with `as const`: `c.json({ type, title, status, detail, instance } as const, status)`. Then the route types check it against the contract at compile time.',
              })
              return
            }
            if (parsed) return
            context.report({
              node,
              message:
                'Validate the response body with its generated schema before returning it: `c.json(XxxSchema.parse(value), status)`. Otherwise a body that drifted from the contract (main.tsp) goes out unnoticed.',
            })
          },
        }
      },
    },

    // 目的: handler がリクエストを受け取る形を 1 つにそろえる。入力は必ず契約（main.tsp から生成した route）の
    //       バリデーターを通った c.req.valid(...) から読み、名前も data に固定する。
    //       c.req.json() / c.req.param() などで直接読むと、検証前の値が usecase に流れ込む。
    //   NG: const body = await c.req.json()
    //   NG: const { id } = c.req.valid('param')
    //   NG: PostUseCase.readPost({ id: c.req.valid('param').id })
    //   NG: const data = c.req.valid('query'); const cookie = c.req.valid('cookie')   // 変数を 2 つに分けている
    //   OK: const data = c.req.valid('param')
    //   OK: const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }
    //       （クエリと Cookie のように入力が 2 か所に分かれるときは、1 つの data にまとめる）
    // c.req.path などのリクエストの入力ではない値は許す。
    'handler-request-valid': {
      meta: {
        docs: { description: "handlers receive input only as `const data = c.req.valid('...')`" },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        // 検証を通さずにリクエストの入力を読むメソッド
        const RAW_READERS = new Set([
          'json',
          'param',
          'query',
          'queries',
          'parseBody',
          'formData',
          'text',
          'arrayBuffer',
          'blob',
        ])
        function isConstData(node) {
          const parent = node.parent
          // { ...c.req.valid('param'), ...c.req.valid('json') } の各要素なら、まとめたオブジェクトで判定する
          if (
            parent?.type === 'SpreadElement' &&
            parent.argument === node &&
            parent.parent?.type === 'ObjectExpression' &&
            parent.parent.properties.every((property) => property.type === 'SpreadElement')
          ) {
            return isConstData(parent.parent)
          }
          return (
            parent?.type === 'VariableDeclarator' &&
            parent.init === node &&
            parent.id.type === 'Identifier' &&
            parent.id.name === 'data' &&
            parent.parent?.type === 'VariableDeclaration' &&
            parent.parent.kind === 'const'
          )
        }
        return {
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.property.type !== 'Identifier' ||
              callee.object.type !== 'MemberExpression' ||
              callee.object.computed ||
              callee.object.object.type !== 'Identifier' ||
              callee.object.object.name !== 'c' ||
              callee.object.property.type !== 'Identifier' ||
              callee.object.property.name !== 'req'
            ) {
              return
            }
            const method = callee.property.name
            if (method === 'valid') {
              if (isConstData(node)) return
              context.report({
                node,
                message:
                  "Receive the validated input in exactly one shape: `const data = c.req.valid('json' | 'form' | 'query' | 'param' | 'cookie' | 'header')` (or `const data = { ...c.req.valid('query'), ...c.req.valid('cookie') }` when the input comes from two places: one `data`, not a second variable). Don't destructure it, rename it, or read it inline, so every handler reads its input the same way.",
              })
              return
            }
            if (!RAW_READERS.has(method)) return
            context.report({
              node,
              message: `\`c.req.${method}()\` reads the request before validation. Declare the input in main.tsp and read it as \`const data = c.req.valid('...')\`, so only values that passed the contract reach the usecase.`,
            })
          },
        }
      },
    },

    // 目的: service で DB を触るのは Effect.tryPromise の try の中だけにする。
    //       外で触ると、DB の失敗に名前（DatabaseError など）が付かず、型から消える。
    //   NG: return Effect.succeed(await db.select().from(posts))
    //   OK: return Effect.tryPromise({ try: () => db.select().from(posts), catch: (cause) => new DatabaseError({ cause }) })
    'service-db-in-try': {
      meta: {
        docs: { description: 'services may touch db only inside Effect.tryPromise({ try })' },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const tryBodies = []
        return {
          CallExpression(node) {
            if (effectMethod(node.callee) !== 'tryPromise') return
            const options = node.arguments[0]
            if (options?.type !== 'ObjectExpression') return
            for (const property of options.properties) {
              if (
                property.type === 'Property' &&
                property.key.type === 'Identifier' &&
                property.key.name === 'try'
              ) {
                tryBodies.push(property.value)
              }
            }
          },
          MemberExpression(node) {
            if (node.object.type !== 'Identifier' || node.object.name !== 'db') return
            if (tryBodies.some((body) => within(node, body))) return
            context.report({
              node,
              message:
                'Touch `db` only inside `Effect.tryPromise({ try: () => db..., catch: (cause) => new DatabaseError({ cause }) })`, so a database failure always has a name in the Effect type.',
            })
          },
        }
      },
    },

    // 目的: main.tsp から生成したスキーマ（@/api/routes の XxxSchema）を使う場所を、handler だけにする。
    //       生成スキーマは HTTP の契約（リクエストの検証とレスポンスの形）なので、HTTP と向き合う handler のもの。
    //       usecase や service が import すると、契約を変えるたびに中の層まで書き換わる。
    //       中の層は、自分の Input スキーマに必要な形（ブランド名も）を自分で書く。
    //   NG: usecases/users.ts で import { EmailSchema } from '@/api/routes'
    //   NG: features/auth/signup-form.tsx で import type { UserSchema } from '@/api/routes'   // 型だけでも不可
    //   NG: api/index.ts で import * as Routes from '@/api/routes'                              // スキーマも入ってくる
    //   OK: handlers/users.ts で import { UserSchema } from '@/api/routes'
    //   OK: api/index.ts で import { postUsersRoute } from '@/api/routes'                       // route は組み立てに使う
    //   OK: usecases/users.ts で email: z.string().brand<'Email'>()                             // 同じブランド名を自分で書く
    // 相対パス（../routes など）も解決して判定する。handlers/ の中は対象外。
    'generated-schema-in-handlers': {
      meta: {
        docs: { description: 'only handlers may import the schemas generated from main.tsp' },
      },
      create(context) {
        const filename = context.filename
        if (/(^|[\\/])src[\\/]api[\\/]handlers[\\/]/.test(filename)) return {}
        const srcRoot = /^(.*[\\/]src)[\\/]/.exec(filename)?.[1]
        function isRoutes(source) {
          if (typeof source !== 'string') return false
          const resolved = source.startsWith('.')
            ? resolve(dirname(filename), source)
            : source.startsWith('@/') && srcRoot
              ? resolve(srcRoot, source.slice(2))
              : undefined
          return (
            resolved !== undefined &&
            /(^|[\\/])src[\\/]api[\\/]routes([\\/]index(\.ts)?)?$/.test(resolved)
          )
        }
        function report(node, what) {
          context.report({
            node,
            message: `Only handlers may use the schemas generated from main.tsp (${what}). They are the HTTP contract: handlers validate requests and parse responses with them. Everywhere else, declare the shape you need in your own Input schema (with the same brand, e.g. \`z.string().brand<'Email'>()\`), so a change of the contract stops at the handler.`,
          })
        }
        // `import { A as B }` の A。文字列で書いた名前（'a-b' as c）も読む。
        function nameOf(node) {
          return node.type === 'Identifier' ? node.name : String(node.value)
        }
        return {
          ImportDeclaration(node) {
            if (!isRoutes(node.source.value)) return
            for (const specifier of node.specifiers) {
              if (specifier.type === 'ImportNamespaceSpecifier') {
                report(specifier, `\`import * as ${specifier.local.name}\` brings in every schema`)
              } else if (
                specifier.type === 'ImportSpecifier' &&
                nameOf(specifier.imported).endsWith('Schema')
              ) {
                report(specifier, `\`${nameOf(specifier.imported)}\``)
              }
            }
          },
          ExportAllDeclaration(node) {
            if (isRoutes(node.source.value))
              report(node, `\`export * from '${node.source.value}'\` re-exports every schema`)
          },
          ExportNamedDeclaration(node) {
            if (!node.source || !isRoutes(node.source.value)) return
            for (const specifier of node.specifiers) {
              if (nameOf(specifier.local).endsWith('Schema'))
                report(specifier, `\`${nameOf(specifier.local)}\``)
            }
          },
        }
      },
    },

    // 目的: 画面から API を fetch で直接呼ばせない。生成した hooks（TanStack Query）か共有 client を通すと、
    //       型・キャッシュのキー・エラーの形が契約とそろう。
    //   NG: const res = await fetch('/api/posts')
    //   OK: const { data } = usePosts({ query: { rows: 20 } })
    // 設定で src/routes・src/features・src/components だけに有効にする。テストは対象外。
    'front-no-fetch': {
      meta: {
        docs: { description: 'front code must call the API through generated hooks, not fetch' },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        return {
          CallExpression(node) {
            if (!isFetchCall(node.callee)) return
            context.report({
              node,
              message:
                'Do not call fetch from UI code. Use the generated hooks (src/hooks) or the shared client (src/lib), so types, query keys and error shapes come from the contract.',
            })
          },
        }
      },
    },

    // 目的: backend で外部へ HTTP を出してよいのを service だけにする。通信は「外の世界に触る 1 回」なので、
    //       DB や R2 と同じく service に閉じ込め、usecase はその結果で判断するだけにする。
    //   NG: usecases/linkPreview.ts で const res = await fetch(url)
    //   OK: services/linkPreview.ts の readLinkPage で fetch し、usecase は LinkPreviewService.readLinkPage を呼ぶ
    'backend-fetch-in-services': {
      meta: { docs: { description: 'backend code may call fetch only inside services' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        return {
          CallExpression(node) {
            if (!isFetchCall(node.callee)) return
            context.report({
              node,
              message:
                'Only services may call fetch. An outgoing HTTP request is a side effect like a DB query: put it in a service function (one request, failures as a named error) and call that from the usecase.',
            })
          },
        }
      },
    },

    // 目的: service の fetch で、リダイレクトを自動で追わせず、タイムアウトを必ず付ける。
    //       リダイレクトを自動で追うと、内部向けの宛先への転送を検証できない（SSRF）。
    //       signal がないと、遅いサイトに Worker を占有される。
    //   NG: await fetch(url)
    //   OK: await fetch(url, { signal, redirect: 'manual', headers: { ... } })
    'service-fetch-options': {
      meta: {
        docs: { description: "service fetch calls must pass redirect: 'manual' and signal" },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        return {
          CallExpression(node) {
            if (!isFetchCall(node.callee)) return
            const options = asObjectExpression(node.arguments[1])
            const redirect = options ? findProperty(options, 'redirect') : null
            const signal = options ? findProperty(options, 'signal') : null
            const manual = redirect?.value?.type === 'Literal' && redirect.value.value === 'manual'
            if (manual && signal) return
            context.report({
              node,
              message:
                "Pass `{ redirect: 'manual', signal }` to fetch in services: follow redirects yourself so each hop can be checked (SSRF), and always set a timeout.",
            })
          },
        }
      },
    },

    // 目的: feature どうしで import し合わない。依存は components → features → routes の一方向にし、
    //       複数の feature を組み合わせるのは routes に書く。feature を 1 つ読めば中身が分かるようにする。
    //   NG: features/profile/components/ProfileView.tsx で import { FollowButton } from '@/features/users/components/FollowButton'
    //   OK: features/profile/components/ProfileView.tsx で import { EditProfileModal } from '@/features/profile/components/EditProfileModal'
    //   OK: routes/_authenticated/profile.$username.tsx で ProfileView と FollowButton を並べる
    'front-no-cross-feature': {
      meta: { docs: { description: 'a feature must not import another feature' } },
      create(context) {
        const own = /(^|[\\/])src[\\/]features[\\/]([^\\/]+)[\\/]/.exec(context.filename)?.[2]
        if (own === undefined) return {}
        function check(node) {
          const source = node.source?.value
          if (typeof source !== 'string') return
          const target = /^@\/features\/([^/]+)/.exec(source)?.[1]
          if (target === undefined || target === own) return
          context.report({
            node: node.source,
            message: `Feature \`${own}\` must not import feature \`${target}\`. Compose features in the route instead (pass the other feature's component in as a prop if it must render inside this one).`,
          })
        }
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
        }
      },
    },

    // 目的: リンクの中にボタンを入れない。HTML として不正で、Tab で 2 回止まり、読み上げも二重になる。
    //   NG: <Link to="/signup"><Button>アカウントを作成</Button></Link>
    //   OK: <Link to="/signup" className="rounded-full bg-sky-500 px-4 py-2">アカウントを作成</Link>
    'front-no-interactive-nesting': {
      meta: { docs: { description: 'disallow buttons inside links' } },
      create(context) {
        return {
          JSXOpeningElement(node) {
            const name = jsxName(node)
            if (name !== 'Button' && name !== 'button') return
            for (let current = node.parent?.parent; current; current = current.parent) {
              if (current.type !== 'JSXElement') continue
              const outer = jsxName(current.openingElement)
              if (outer !== 'Link' && outer !== 'a') continue
              context.report({
                node,
                message: `Do not put a <${name}> inside a <${outer}>. Nested interactive elements are invalid HTML and are announced and focused twice. Style the link itself as a button instead.`,
              })
              return
            }
          },
        }
      },
    },

    // 目的: ホバーでだけ表示する要素（編集ボタンなど）を作らせない。タッチ端末にはホバーがないので、
    //       そこにある操作に気づけない。キーボードのフォーカスで表示しても、タッチ端末では見えないまま。
    //   NG: className="opacity-0 group-hover:opacity-100"
    //   NG: className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
    //   NG: className="invisible hover:visible"
    //   OK: className="bg-gray-800/75 hover:bg-gray-700"   // 常に表示し、ホバーでは見た目だけ変える
    'front-hover-only-visibility': {
      meta: { docs: { description: 'do not show elements only on hover' } },
      create(context) {
        // className="…" か className={`…`} の、${} の外の文字列
        function classText(value) {
          if (value?.type === 'Literal' && typeof value.value === 'string') return value.value
          if (
            value?.type === 'JSXExpressionContainer' &&
            value.expression.type === 'TemplateLiteral'
          ) {
            return value.expression.quasis.map((quasi) => quasi.value.raw).join(' ')
          }
          return null
        }
        return {
          JSXAttribute(node) {
            if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'className') return
            const text = classText(node.value)
            if (text === null) return
            const classes = text.split(/\s+/)
            const hidden = classes.includes('opacity-0') || classes.includes('invisible')
            const onHover = classes.some((name) =>
              /^(group|peer)?(\/[\w-]+)?-?hover(\/[\w-]+)?:(opacity-100|visible)$/.test(name),
            )
            if (!hidden || !onHover) return
            context.report({
              node,
              message:
                'This element is only shown on hover. Touch screens have no hover (and keyboard focus does not help there), so the action stays undiscoverable. Show it all the time and use hover only to change its look.',
            })
          },
        }
      },
    },

    // =========================================================================
    // 4. domain を純粋関数に保つ（同じ入力なら常に同じ結果を返し、副作用を持たない）
    // =========================================================================

    // 目的: domain が import してよいものを「zod と同じ domain のファイル」だけにする（許可した物以外は全部ダメ）。
    //       禁止リストだと、新しいライブラリ（ID 発行・日付・HTTP クライアントなど）を足すたびに漏れる。
    //   NG: import { createId } from '@paralleldrive/cuid2'
    //   NG: import { Effect } from 'effect'
    //   NG: import { db } from '@/api/infra'
    //   NG: import { something } from '../services/posts'
    //   OK: import * as z from 'zod'
    //   OK: import { makePost } from './post'
    //   OK: import * as PostDomain from '@/api/domain'
    // テスト（*.test.ts）は対象外（テストランナーを import するため）。
    'domain-import-allowlist': {
      meta: { docs: { description: 'domain may import only zod and other domain modules' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const allowed = [/^zod(\/.*)?$/, /^\.\/[^/]+$/, /^@\/api\/domain(\/.*)?$/]
        function message(source) {
          return `Domain may import only zod and other domain modules, not \`${source}\`. Domain is pure functions over plain values: anything that talks to the outside world (db, http, ids, the clock, effect) belongs in a usecase or service, which passes the resulting values in as arguments.`
        }
        function check(node) {
          const source = node.source?.value
          if (typeof source !== 'string') return
          if (allowed.some((pattern) => pattern.test(source))) return
          context.report({ node: node.source, message: message(source) })
        }
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
          ImportExpression(node) {
            context.report({ node, message: message('import()') })
          },
          CallExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
              context.report({ node, message: message('require()') })
            }
          },
        }
      },
    },

    // 目的: domain を純粋関数に保つ。今の時刻・乱数・UUID は呼ぶたびに値が変わり、
    //       同じ引数でも答えが変わる（テストに期待値が書けない）。呼ぶ側で作って引数で渡す。
    //   NG: return input.exp < Date.now() / 1000
    //   NG: const id = crypto.randomUUID()
    //   NG: const createdAt = new Date()
    //   OK: return input.exp < input.now   // now は usecase / service で読んで渡す
    //   OK: new Date('2026-01-15T09:30:00.000Z')   // 引数のある Date は値が決まるので許す
    // import で持ち込むもの（db や createId）は domain-import-allowlist が止める。これはグローバルのぶんを止める。
    // テスト（*.test.ts）は対象外。
    'domain-no-nondeterminism': {
      meta: { docs: { description: 'domain must not read the clock or generate random values' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const fix =
          'Domain functions must return the same answer for the same arguments. Read the clock / generate the id in the usecase (or service) and pass the value in as an argument.'
        // グローバル名 -> 禁止するメソッド
        const banned = {
          Date: ['now'],
          Math: ['random'],
          crypto: ['randomUUID', 'getRandomValues'],
          performance: ['now'],
        }
        function memberName(node) {
          if (node.type !== 'MemberExpression' || node.computed) return null
          let object = node.object
          // globalThis.crypto.randomUUID() のような形も見る
          if (
            object.type === 'MemberExpression' &&
            !object.computed &&
            object.object.type === 'Identifier' &&
            object.object.name === 'globalThis'
          ) {
            object = object.property
          }
          if (object.type !== 'Identifier' || node.property.type !== 'Identifier') return null
          const methods = banned[object.name]
          if (!methods || !methods.includes(node.property.name)) return null
          return `${object.name}.${node.property.name}()`
        }
        return {
          CallExpression(node) {
            const name = memberName(node.callee)
            if (name) {
              context.report({ node, message: `\`${name}\` in domain. ${fix}` })
              return
            }
            // Date() は今の時刻の文字列を返す
            if (node.callee.type === 'Identifier' && node.callee.name === 'Date') {
              context.report({ node, message: `\`Date()\` in domain. ${fix}` })
            }
          },
          NewExpression(node) {
            if (
              node.callee.type === 'Identifier' &&
              node.callee.name === 'Date' &&
              node.arguments.length === 0
            ) {
              context.report({ node, message: `\`new Date()\` in domain. ${fix}` })
            }
          },
        }
      },
    },

    // 目的: domain を「引数を受け取って値を返すだけ」に保つ。外の世界に触れる書き方を止める。
    //   NG: await fetch(url)                 // I/O
    //   NG: console.log(post)                // I/O（ログは usecase の Effect.log で）
    //   NG: setTimeout(() => {}, 1000)       // タイマー
    //   NG: async function makePost() {}     // domain は同期。待つものは usecase で待つ
    //   OK: export function isSameUser(input) { return input.userId === input.targetId }
    // テスト（*.test.ts）は対象外。
    'domain-no-side-effects': {
      meta: { docs: { description: 'domain functions must not perform I/O or be async' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const IO_CALLS = new Set([
          'fetch',
          'setTimeout',
          'setInterval',
          'setImmediate',
          'queueMicrotask',
          'requestAnimationFrame',
        ])
        const IO_OBJECTS = new Set([
          'console',
          'process',
          'window',
          'document',
          'navigator',
          'localStorage',
          'sessionStorage',
          'caches',
          'indexedDB',
        ])
        const IO_CONSTRUCTORS = new Set(['XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker'])
        const tail =
          'Domain functions take values and return values; do this in the usecase (or service) and pass the result in.'
        function reportAsync(node) {
          if (node.async) {
            context.report({
              node,
              message: `Async function in domain. Domain is synchronous - await things in the usecase and pass the awaited values in.`,
            })
          }
        }
        return {
          CallExpression(node) {
            if (node.callee.type === 'Identifier' && IO_CALLS.has(node.callee.name)) {
              context.report({ node, message: `\`${node.callee.name}()\` in domain. ${tail}` })
            }
          },
          NewExpression(node) {
            if (node.callee.type === 'Identifier' && IO_CONSTRUCTORS.has(node.callee.name)) {
              context.report({ node, message: `\`new ${node.callee.name}()\` in domain. ${tail}` })
            }
          },
          MemberExpression(node) {
            if (node.object.type === 'Identifier' && IO_OBJECTS.has(node.object.name)) {
              context.report({ node, message: `\`${node.object.name}\` in domain. ${tail}` })
            }
          },
          FunctionDeclaration: reportAsync,
          FunctionExpression: reportAsync,
          ArrowFunctionExpression: reportAsync,
        }
      },
    },

    // 目的: domain の純粋関数には必ずテストを書かせる。入力と出力だけで確かめられるので、モックが要らず安い。
    //   NG: src/api/domain/media.ts だけがある
    //   OK: src/api/domain/media.ts と src/api/domain/media.test.ts がある
    // まとめて再エクスポートするだけの index.ts は対象外。
    'domain-require-test': {
      meta: { docs: { description: 'every domain module must have a sibling .test.ts' } },
      create(context) {
        const filename = context.filename
        if (
          !DOMAIN_PATH.test(filename) ||
          TEST_FILE.test(filename) ||
          /(^|[\\/])index\.tsx?$/u.test(filename)
        ) {
          return {}
        }
        const testFile = filename.replace(/\.(tsx?)$/u, '.test.$1')
        return {
          Program(node) {
            if (existsSync(testFile)) return
            context.report({
              node,
              message: `Domain module has no test. Add \`${testFile.split(/[\\/]/u).at(-1)}\` next to it: domain functions are pure, so they can be tested with plain inputs and outputs.`,
            })
          },
        }
      },
    },

    // 目的: domain のファイルを「<関数名>Input と、それを受け取る関数」の組だけで組み立てる（Input 1 つに関数 1 つ）。
    //       どの関数の入力でもないスキーマ（途中の値を parse して形を整える EmailSchema など）を置くと、
    //       検証が純粋関数の中に入り込む。値を検証して形を整えるのは、その値が外から入ってくる境界の仕事
    //       （リクエストなら main.tsp から生成したスキーマ、外部 API の応答なら service のスキーマ）。
    //       domain は、検証済みの値を Input の型で受け取って、判断だけをする。
    //   NG: const EmailSchema = z.string().trim().toLowerCase().pipe(z.email()).brand<'Email'>()   // どの関数の Input でもない
    //   NG: const MakeProfileInput = z.object({ … })                    // makeProfile という関数がない
    //   NG: email: EmailSchema.safeParse(input.email).data              // domain の中で parse している
    //   NG: z.email().safeParse(input.email).success                    // その場で作ったスキーマでも同じ
    //   OK: const MakeGithubProfileInput = z.object({ … }).readonly().meta({ … })
    //       export const makeGithubProfile = (input: z.infer<typeof MakeGithubProfileInput>) => …
    //   OK: const MAX_TEXT_LENGTH = 300                                 // スキーマでない定数は置いてよい
    // 関数 → Input の向き（引数が <関数名>Input 1 つであること）は layer-function-shape が見る。
    // 設定で src/api/domain/** だけに有効にする。index.ts とテストは対象外。
    'domain-input-function-pair': {
      meta: {
        docs: {
          description:
            'every schema of a domain module is the Input of exactly one function, and nothing is parsed there',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename) || /(^|[\\/])index\.tsx?$/u.test(filename)) return {}
        const PARSERS = new Set([
          'parse',
          'safeParse',
          'parseAsync',
          'safeParseAsync',
          'decode',
          'safeDecode',
          'encode',
          'safeEncode',
        ])
        // モジュール直下で宣言したスキーマの名前（parse の呼び出しを見分けるのに使う）
        const schemaNames = new Set()
        function camel(name) {
          return name.charAt(0).toLowerCase() + name.slice(1)
        }
        return {
          Program(program) {
            const functionNames = new Set()
            const schemas = []
            for (const statement of program.body) {
              const declaration = unwrapExport(statement)
              if (declaration?.type === 'FunctionDeclaration' && declaration.id) {
                functionNames.add(declaration.id.name)
              }
              if (declaration?.type !== 'VariableDeclaration') continue
              for (const declarator of declaration.declarations) {
                if (declarator.id.type !== 'Identifier') continue
                if (functionOf(declarator.init) !== null) {
                  functionNames.add(declarator.id.name)
                } else if (isSchemaInit(declarator.init)) {
                  schemas.push(declarator.id)
                  schemaNames.add(declarator.id.name)
                }
              }
            }
            for (const id of schemas) {
              const name = id.name
              if (!name.endsWith('Input') || name === 'Input') {
                context.report({
                  node: id,
                  message: `\`${name}\` is not the Input of a function. A domain module holds pairs of \`<Name>Input\` and the function that takes it, and nothing is validated inside it: give values their shape where they enter (the generated request schema, or the schema a service parses an outside response with) and take them here already typed, as a property of an Input.`,
                })
                continue
              }
              const fn = camel(name.slice(0, -'Input'.length))
              if (!functionNames.has(fn)) {
                context.report({
                  node: id,
                  message: `\`${name}\` has no function. One Input belongs to one function: declare \`export const ${fn} = (input: z.infer<typeof ${name}>) => …\` in this file, or remove the schema.`,
                })
              }
            }
          },
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.property.type !== 'Identifier' ||
              !PARSERS.has(callee.property.name)
            ) {
              return
            }
            // `z.email().safeParse(x)`（その場で作ったスキーマ）か、`XxxInput.parse(x)`（このファイルのスキーマ）
            const { root } = readChain(callee.object)
            if (root !== 'z' && !schemaNames.has(root)) return
            context.report({
              node: callee.property,
              message: `Do not \`.${callee.property.name}()\` in the domain. A domain function takes values that are already validated (its Input is only a type) and decides: validate and normalize where the value enters, in the generated request schema or in the schema a service parses an outside response with.`,
            })
          },
        }
      },
    },

    // =========================================================================
    // 5. 値を書き換えない（検証済みの値や返した値を、あとから変更しない）
    // =========================================================================

    // 目的: let を使わせない。再代入があると、その変数が「今」何なのかを上から追い続けることになる。
    //   NG: let total = 0; for (const item of items) total += item.price
    //   OK: const total = items.reduce((sum, item) => sum + item.price, 0)
    // テスト（*.test.ts）は対象外。
    'no-let': {
      meta: { docs: { description: 'disallow let; build values with const and new values' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        return {
          VariableDeclaration(node) {
            if (node.kind !== 'let') return
            context.report({
              node,
              message:
                'Do not use `let`. A reassigned variable makes the reader track what it holds at each line. Compute the value once with `const` (map / filter / reduce / a ternary), or return a new value instead of updating the old one.',
            })
          },
        }
      },
    },

    // 目的: 配列をその場で書き換えさせない。同じ配列を持つ別の場所にも変更が見えてしまう。
    //   NG: items.push(item) / items.sort(byDate) / items.splice(0, 1) / items.reverse()
    //   OK: [...items, item] / items.toSorted(byDate) / items.toSpliced(0, 1) / items.toReversed()
    // テスト（*.test.ts）は対象外。
    'no-array-mutation': {
      meta: { docs: { description: 'disallow in-place array mutation methods' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const instead = {
          push: '[...items, item]',
          pop: 'items.slice(0, -1) / items.at(-1)',
          shift: 'items.slice(1) / items[0]',
          unshift: '[item, ...items]',
          splice: 'items.toSpliced(...)',
          sort: 'items.toSorted(...)',
          reverse: 'items.toReversed()',
          fill: 'Array.from({ length }, () => value)',
          copyWithin: 'a new array built with slice / spread',
        }
        return {
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.property.type !== 'Identifier'
            )
              return
            const name = callee.property.name
            if (!Object.hasOwn(instead, name)) return
            context.report({
              node,
              message: `Do not mutate an array in place with \`.${name}()\`. Anyone holding the same array sees the change. Build a new array instead: ${instead[name]}.`,
            })
          },
        }
      },
    },

    // 目的: オブジェクトのプロパティを書き換えさせない。const でも中身は書き換えられてしまう。
    //   NG: const user = { name }; user.name = name.trim()
    //   NG: delete user.password
    //   OK: const user = { name: name.trim() }
    //   OK: const { password, ...rest } = user
    // 例外: React の ref（ref.current = …）と、ref の先の DOM への書き込み（inputRef.current.value = ''）は許す。
    //       ref は書き換えるための入れ物で、DOM は命令的に操作するものなので。テストは対象外。
    'no-property-assignment': {
      meta: { docs: { description: 'disallow assigning to or deleting object properties' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const message =
          'Do not modify an object property. Build a new object instead (`{ ...value, field }`, or destructure with `const { field, ...rest } = value` to drop one). Only React refs (`ref.current = …`, `inputRef.current.value = …`) are exempt.'
        function isCurrent(node) {
          return (
            node.type === 'MemberExpression' &&
            !node.computed &&
            node.property.type === 'Identifier' &&
            node.property.name === 'current'
          )
        }
        // ref.current = … と、ref の先の DOM への書き込み（inputRef.current.value = ''）は許す
        function isRefCurrent(node) {
          return isCurrent(node) || (node.type === 'MemberExpression' && isCurrent(node.object))
        }
        return {
          AssignmentExpression(node) {
            if (node.left.type === 'MemberExpression' && !isRefCurrent(node.left))
              context.report({ node, message })
          },
          UpdateExpression(node) {
            if (node.argument.type === 'MemberExpression' && !isRefCurrent(node.argument))
              context.report({ node, message })
          },
          UnaryExpression(node) {
            if (node.operator === 'delete') context.report({ node, message })
          },
        }
      },
    },

    // 目的: 書き換えないつもりの値を、型でも書き換えられないようにする（as const で readonly とリテラル型にする）。
    //       1) モジュールの一番上で const に入れるオブジェクト・配列リテラル（定数表）
    //       2) backend の domain / usecases / services が返すオブジェクト・配列リテラル（返した値をあとから書き換えさせない）
    //   NG: const sizes = { sm: 'h-8', md: 'h-10' }
    //   NG: return { authors, repostCounts }                  // src/api/services/posts.ts
    //   NG: postParts.authors.map((author) => [author.id, author])   // src/api/domain/post.ts
    //   OK: const sizes = { sm: 'h-8', md: 'h-10' } as const satisfies Record<Size, string>
    //   OK: return { authors, repostCounts } as const
    // 例外: front の返り値（React の state 更新・useMemo など）は 2) の対象外。テストも対象外。
    //       文字列・数値などのプリミティブは、const ならもともとリテラル型なので要らない。
    'require-as-const': {
      meta: {
        docs: {
          description:
            'object / array literals that are not meant to change must end with as const',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename)) return {}
        const checkReturns = /(^|[\\/])src[\\/]api[\\/](domain|usecases|services)[\\/]/.test(
          filename,
        )
        function isAsConst(node) {
          return (
            node.type === 'TSAsExpression' &&
            node.typeAnnotation.type === 'TSTypeReference' &&
            node.typeAnnotation.typeName.type === 'Identifier' &&
            node.typeAnnotation.typeName.name === 'const'
          )
        }
        // `( … )` と `satisfies T` は外して見る（`{ … } as const satisfies T` は OK、`{ … } satisfies T` は NG）
        function unwrap(node) {
          if (node.type === 'ParenthesizedExpression') return unwrap(node.expression)
          if (node.type === 'TSSatisfiesExpression') return unwrap(node.expression)
          return node
        }
        function check(node, where) {
          if (!node) return
          const inner = unwrap(node)
          if (isAsConst(inner)) return
          if (inner.type !== 'ObjectExpression' && inner.type !== 'ArrayExpression') return
          context.report({
            node,
            message: `Add \`as const\` to this ${inner.type === 'ObjectExpression' ? 'object' : 'array'} literal (${where}), so it is typed readonly and cannot be modified later. With \`satisfies\`, write \`{ … } as const satisfies T\`.`,
          })
        }
        return {
          VariableDeclarator(node) {
            const declaration = node.parent
            const scope = declaration.parent
            if (declaration.kind !== 'const') return
            if (
              scope.type === 'Program' ||
              (scope.type === 'ExportNamedDeclaration' && scope.parent.type === 'Program')
            )
              check(node.init, 'a module-level constant')
          },
          ReturnStatement(node) {
            if (checkReturns)
              check(node.argument, 'a value returned from domain / usecases / services')
          },
          ArrowFunctionExpression(node) {
            if (checkReturns && node.expression)
              check(node.body, 'a value returned from domain / usecases / services')
          },
        }
      },
    },

    // =========================================================================
    // 6. 失敗を隠さない（失敗は名前の付いたエラーにし、握りつぶすときは必ずログを出す）
    // =========================================================================

    // 目的: backend で throw させない。throw した失敗は型に出ず、呼ぶ側は何を扱えばいいか分からない。
    //       失敗は Schema.TaggedError を return yield* で上げ、handler の Match.exhaustive で扱い忘れを型エラーにする。
    //   NG: if (!post) throw new NotFoundError({ message: '投稿が見つかりません' })
    //   NG: throw new Error('unreachable')
    //   OK: if (!post) return yield* new NotFoundError({ message: '投稿が見つかりません' })
    //   OK: domain では失敗を値で返す（例: 受け付けないコールバックは undefined）。usecase が失敗に読み替える
    // 例外: front（TanStack Router の `throw redirect()` など）は対象外。設定で src/api/** だけに有効にする。
    // テスト（*.test.ts）も対象外。
    'no-throw': {
      meta: {
        docs: { description: 'backend code must not throw; raise a tagged error with yield*' },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        return {
          ThrowStatement(node) {
            context.report({
              node,
              message:
                "Do not throw in the backend. A thrown error is invisible in the type, so callers cannot know what to handle. Write `return yield* new XxxError(...)` (a Schema.TaggedError) so it shows up in Effect<A, E> and the handler's Match.exhaustive forces it to be mapped to an HTTP status. In domain, return a value (e.g. undefined) and let the usecase turn it into a failure.",
            })
          },
        }
      },
    },

    // 目的: 失敗の上げ方を 1 つにそろえる。Schema.TaggedError はそのまま yield* できるので、
    //       `return yield* new XxxError(...)` と書く。return を付けないと、TypeScript は「ここで終わる」と
    //       分からず、その先で値が undefined かもしれないと言い続ける（読む人も、続きが動くように見える）。
    //   NG: if (user === undefined) yield* new UnauthorizedError({ message: '…' })        // return がない
    //   NG: return yield* Effect.fail(new UnauthorizedError({ message: '…' }))            // Effect.fail で包んでいる
    //   OK: if (user === undefined) return yield* new UnauthorizedError({ message: '…' })
    //   OK: if (created.failure._tag === 'DatabaseError') return yield* created.failure   // 受け取った失敗をそのまま上げる
    //   OK: Effect.tryPromise({ try: …, catch: (cause) => new DatabaseError({ cause }) })   // ジェネレーターの外では yield* しない
    // テスト（*.test.ts）は対象外。
    'effect-return-error': {
      meta: {
        docs: { description: 'raise a failure with `return yield* new XxxError(...)`' },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        function isFailCall(node) {
          return node?.type === 'CallExpression' && effectMethod(node.callee) === 'fail'
        }
        return {
          YieldExpression(node) {
            if (!node.delegate) return
            const argument = node.argument
            if (isFailCall(argument) && argument.arguments[0]?.type === 'NewExpression') {
              context.report({
                node: argument,
                message:
                  'Inside a generator, raise the error itself: `return yield* new XxxError(...)`. A Schema.TaggedError can be yielded as it is, so `Effect.fail(...)` only adds noise here (keep `Effect.fail` for places without a generator, such as the callback of `Effect.catchTag`).',
              })
              return
            }
            if (argument?.type !== 'NewExpression' && !isFailCall(argument)) return
            if (node.parent?.type === 'ReturnStatement') return
            context.report({
              node,
              message:
                'Always `return` when raising an error: `return yield* new XxxError(...)`. Without `return`, TypeScript does not know that the function stops here and keeps treating the checked value as possibly missing on the lines below.',
            })
          },
        }
      },
    },

    // 目的: backend で try / catch を書かせない。catch の error は unknown で、何の失敗かが型から消える。
    //   NG: try { await db.insert(...) } catch (error) { ... }
    //   OK: Effect.tryPromise({ try: () => db.insert(...), catch: (cause) => new DatabaseError({ cause }) })
    // テスト（*.test.ts）は対象外。設定で src/api/** だけに有効にする。
    'no-try-catch': {
      meta: {
        docs: { description: 'backend code must not use try / catch; use Effect.tryPromise' },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        return {
          TryStatement(node) {
            context.report({
              node,
              message:
                'Do not use try / catch in the backend. The caught error is `unknown`, so the failure disappears from the type. Wrap the call in `Effect.tryPromise({ try, catch: (cause) => new XxxError({ cause }) })` so it has a name (a Schema.TaggedError) in Effect<A, E>.',
            })
          },
        }
      },
    },

    // 目的: handler の失敗の振り分けを、返すステータスコードの小さい順（4xx → 5xx）に並べる。
    //       spec（main.tsp）のレスポンスの並びと同じ順になり、上から読むと軽い失敗から重い失敗の順になる。
    //       同じコード（404 が 2 つなど）どうしの順は問わない。
    //   NG: Match.value(error).pipe(Match.tag('DatabaseError', ... 503), Match.tag('NotFoundError', ... 404), Match.exhaustive)
    //   OK: Match.value(error).pipe(Match.tag('NotFoundError', ... 404), Match.tag('DatabaseError', ... 503), Match.exhaustive)
    'match-status-order': {
      meta: {
        docs: {
          description: 'Match.tag branches must be ordered by the status code they return',
        },
      },
      create(context) {
        /** 分岐の中で最初に見つかる c.json(..., 404) / c.body(null, 204) / c.redirect(url, 302) のステータスコード。 */
        function statusCodeOf(node) {
          if (node === null || typeof node !== 'object') return undefined
          if (
            node.type === 'CallExpression' &&
            node.callee.type === 'MemberExpression' &&
            !node.callee.computed &&
            node.callee.object.type === 'Identifier' &&
            node.callee.object.name === 'c' &&
            node.callee.property.type === 'Identifier' &&
            ['json', 'body', 'redirect'].includes(node.callee.property.name) &&
            node.arguments[1]?.type === 'Literal' &&
            typeof node.arguments[1].value === 'number'
          ) {
            return node.arguments[1].value
          }
          for (const [key, value] of Object.entries(node)) {
            if (key === 'parent') continue
            const children = Array.isArray(value) ? value : [value]
            for (const child of children) {
              if (child !== null && typeof child === 'object' && typeof child.type === 'string') {
                const code = statusCodeOf(child)
                if (code !== undefined) return code
              }
            }
          }
          return undefined
        }
        function isMatchCall(node, name) {
          return (
            node?.type === 'CallExpression' &&
            node.callee.type === 'MemberExpression' &&
            !node.callee.computed &&
            node.callee.object.type === 'Identifier' &&
            node.callee.object.name === 'Match' &&
            node.callee.property.type === 'Identifier' &&
            node.callee.property.name === name
          )
        }
        return {
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.property.type !== 'Identifier' ||
              callee.property.name !== 'pipe' ||
              !isMatchCall(callee.object, 'value')
            ) {
              return
            }
            const branches = node.arguments.flatMap((argument) => {
              if (!isMatchCall(argument, 'tag')) return []
              const tag =
                argument.arguments[0]?.type === 'Literal' ? argument.arguments[0].value : '?'
              const code = statusCodeOf(argument.arguments[1])
              return code === undefined ? [] : [{ tag, code }]
            })
            const codes = branches.map((branch) => branch.code)
            const sorted = codes.toSorted((a, b) => a - b)
            if (codes.every((code, index) => code === sorted[index])) return
            context.report({
              node,
              message: `Order the \`Match.tag\` branches by the status code they return (${branches.map((branch) => `${branch.tag} → ${branch.code}`).join(', ')}). List them as ${sorted.join(', ')}, the same order as the responses in main.tsp.`,
            })
          },
        }
      },
    },

    // 目的: 失敗の振り分けで「その他」を作らせない。Match.exhaustive で終えれば、失敗の種類が増えたときに型エラーになる。
    //       Match.orElse で「残りは 500」と書くと、新しい失敗が黙ってそこに落ちる。
    //   NG: Match.value(error).pipe(Match.tag('NotFoundError', ...), Match.orElse(() => /* 500 */))
    //   NG: Match.value(error).pipe(Match.tag('NotFoundError', ...))   // 終わりがない
    //   OK: Match.value(error).pipe(Match.tag('NotFoundError', ...), Match.tag('DatabaseError', ...), Match.exhaustive)
    'match-exhaustive': {
      meta: {
        docs: {
          description:
            'Match pipelines must end with Match.exhaustive; Match.orElse is not allowed',
        },
      },
      create(context) {
        function isMatchMember(node, name) {
          return (
            node?.type === 'MemberExpression' &&
            !node.computed &&
            node.object.type === 'Identifier' &&
            node.object.name === 'Match' &&
            node.property.type === 'Identifier' &&
            node.property.name === name
          )
        }
        return {
          MemberExpression(node) {
            if (isMatchMember(node, 'orElse')) {
              context.report({
                node,
                message:
                  'Do not use `Match.orElse`. A catch-all branch swallows every failure added later without a type error. List each `_tag` with `Match.tag` and end with `Match.exhaustive`.',
              })
            }
          },
          CallExpression(node) {
            // Match.value(x).pipe(...) の形だけを見る
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.property.type !== 'Identifier' ||
              callee.property.name !== 'pipe'
            ) {
              return
            }
            const target = callee.object
            if (target.type !== 'CallExpression' || !isMatchMember(target.callee, 'value')) return
            const last = node.arguments.at(-1)
            if (isMatchMember(last, 'exhaustive')) return
            context.report({
              node,
              message:
                'End this `Match.value(...).pipe(...)` with `Match.exhaustive`, so that adding a new failure to the Effect makes this a type error instead of an unhandled case.',
            })
          },
        }
      },
    },

    // 目的: 失敗を黙って飲み込ませない。Effect.catch などで失敗を消すなら、必ずログを出すか、別の失敗にする。
    //       Effect.ignore は何も残さずに消すので使わない。
    //   NG: deleteBucket({ key }).pipe(Effect.catch(() => Effect.void))
    //   NG: deleteBucket({ key }).pipe(Effect.ignore)
    //   OK: deleteBucket({ key }).pipe(Effect.catch((error) => Effect.logError('r2 delete failed', error.cause)))
    //   OK: readRow().pipe(Effect.catch((error) => Effect.fail(new NotFoundError({ message: '…' }))))
    'catch-must-log': {
      meta: {
        docs: {
          description: 'recovering from a failure must log it or turn it into another failure',
        },
      },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const RECOVER =
          /^(catch|catchAll|catchCause|catchAllCause|catchTag|catchTags|catchIf|catchSome|catchSomeCause|orElse|orElseSucceed|orElseFail)$/
        const open = []
        return {
          // Effect.ignore は pipe(Effect.ignore) のように値として渡されるので、呼び出しではなく参照で見る
          MemberExpression(node) {
            const method = effectMethod(node)
            if (method === null || !method.startsWith('ignore')) return
            context.report({
              node,
              message: `Do not use \`Effect.${method}\`: it drops the failure without a trace. Use \`Effect.catch((error) => Effect.logError('...', error.cause))\` so the failure is at least logged.`,
            })
          },
          CallExpression(node) {
            const method = effectMethod(node.callee)
            if (method === null) return
            if (RECOVER.test(method)) {
              open.push({ node, method, handled: false })
              return
            }
            if (method.startsWith('log') || method === 'fail' || method === 'failSync') {
              for (const frame of open) if (within(node, frame.node)) frame.handled = true
            }
          },
          'CallExpression:exit'(node) {
            const index = open.findIndex((frame) => frame.node === node)
            if (index === -1) return
            const [frame] = open.splice(index, 1)
            if (frame.handled) return
            context.report({
              node,
              message: `\`Effect.${frame.method}\` swallows the failure. Log it (\`Effect.logError('...', error.cause)\`) or turn it into another named failure (\`Effect.fail(new XxxError(...))\`) so it never disappears silently.`,
            })
          },
        }
      },
    },

    // =========================================================================
    // 7. 形を 1 つにそろえる（関数の引数・クラス・型）
    // =========================================================================

    // 目的: usecase / service / domain の関数の形を 1 つにそろえる。引数は Zod の Input スキーマ 1 つだけ。
    //       形が 1 つなら、人も AI も既存の関数を 1 つ読めば同じ形で書ける。引数の順番の取り違えも起きない。
    //   NG: export function readOauthCallback(code: string, state: string)
    //   NG: export const createUser = Effect.fn('createUser')(function* (name: string, email: string) { … })
    //   NG: export function readOauthCallback(input: z.infer<typeof CallbackInput>)   // 名前が関数とずれている
    //   OK: const CreateUserInput = z.object({ ... }).readonly().meta({ ... })
    //       export const createUser = Effect.fn('createUser')(function* (input: z.infer<typeof CreateUserInput>) { … })
    //   OK: export function readOauthCallback(input: z.infer<typeof ReadOauthCallbackInput>) { … }   // domain（Effect を返さない）
    //   OK: export const readJwks = Effect.fn('readJwks')(() => …)   // 受け取るものがなければ引数なし
    // 設定で src/api/{usecases,services,domain}/** だけに有効にする。index.ts とテストは対象外。
    'layer-function-shape': {
      meta: {
        docs: {
          description: 'layer functions take a single readonly Zod Input named after the function',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename) || /(^|[\\/])index\.tsx?$/.test(filename)) return {}
        const schemas = new Map()
        const functions = []
        function pascal(name) {
          return name.charAt(0).toUpperCase() + name.slice(1)
        }
        // z.infer<typeof Xxx> の Xxx を返す
        function inferredSchemaName(annotation) {
          const type = annotation?.typeAnnotation
          if (type?.type !== 'TSTypeReference') return null
          const typeName = type.typeName
          const isZInfer =
            typeName?.type === 'TSQualifiedName' &&
            typeName.left.type === 'Identifier' &&
            typeName.left.name === 'z' &&
            typeName.right.name === 'infer'
          if (!isZInfer) return null
          const params = type.typeArguments?.params ?? []
          const query = params[0]
          if (query?.type !== 'TSTypeQuery' || query.exprName.type !== 'Identifier') return null
          return query.exprName.name
        }
        return {
          VariableDeclarator(node) {
            if (node.id.type === 'Identifier' && node.init) {
              schemas.set(node.id.name, chainMethodNames(node.init))
            }
          },
          // モジュール直下の関数をすべて見る。export していない補助関数も同じ形にする
          // （`profile: ReturnType<typeof makeProfile>` のような、他の関数の戻り値に寄りかかった引数にしない）。
          Program(program) {
            for (const statement of program.body) {
              const declaration =
                statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
              if (declaration?.type === 'FunctionDeclaration' && declaration.id) {
                functions.push({ id: declaration.id, params: declaration.params })
              }
              // const f = Effect.fn('f')(function* (input) { … }) / const f = (input) => …
              if (declaration?.type === 'VariableDeclaration') {
                for (const declarator of declaration.declarations) {
                  const fn = functionOf(declarator.init)
                  if (declarator.id.type === 'Identifier' && fn !== null) {
                    functions.push({ id: declarator.id, params: fn.params })
                  }
                }
              }
            }
          },
          'Program:exit'() {
            for (const fn of functions) {
              // 受け取るものがない関数（公開鍵の一覧を返すだけ、など）は引数なしでよい
              if (fn.params.length === 0) continue
              const name = fn.id.name
              const expected = `${pascal(name)}Input`
              const [param, ...rest] = fn.params
              const schema =
                param?.type === 'Identifier' && param.name === 'input' && rest.length === 0
                  ? inferredSchemaName(param.typeAnnotation)
                  : null
              if (schema !== expected) {
                context.report({
                  node: fn.id,
                  message: `\`${name}\` must take exactly one argument: \`input: z.infer<typeof ${expected}>\` (or none at all). Declare \`const ${expected} = z.object({ ... }).readonly().meta({ ... })\` in this file. One shape for every function means anyone (or any AI) can copy an existing one, and arguments can never be passed in the wrong order.`,
                })
                continue
              }
              const chain = schemas.get(expected)
              if (!chain) {
                context.report({
                  node: fn.id,
                  message: `Declare \`const ${expected} = z.object({ ... }).readonly().meta({ ... })\` in the same file as \`${name}\`.`,
                })
              } else if (!chain.includes('readonly')) {
                context.report({
                  node: fn.id,
                  message: `\`${expected}\` must end with \`.readonly()\` so \`${name}\` cannot modify what it is given.`,
                })
              }
            }
          },
        }
      },
    },

    // 目的: Effect を返す関数の書き方を 1 つにそろえる（Effect の LLMS.md / AGENTS.md の「Using Effect.fn」と同じ）。
    //       Effect.fn('<関数名>') は、スタックトレースに関数名を出し、同じ名前のトレース（span）も付ける。
    //   NG: export function createUser(input: …) { return Effect.gen(function* () { … }) }   // Effect.gen を返す関数
    //   NG: export const createUser = (input: …) => Effect.gen(function* () { … })
    //   NG: export const createUser = Effect.fn('create')(function* (input: …) { … })        // 名前が関数とずれている
    //   NG: export const createUser = Effect.fn(function* (input: …) { … })                  // 名前がない
    //   NG: Effect.fn('createUser')(function* (input: …) { … }).pipe(Effect.annotateLogs(…)) // .pipe でつないでいる
    //   OK: export const createUser = Effect.fn('createUser')(function* (
    //         input: z.infer<typeof CreateUserInput>,
    //       ) { … })
    //   OK: Effect.fn('createUser')(function* (input: …) { … }, Effect.annotateLogs({ … }))  // 追加の処理は引数で渡す
    //       // 失敗からの立て直しは引数で渡さず、中で `yield* Effect.result(...)` と `if` で書く（effect-generator-style）
    //   OK: export const readJwks = Effect.fn('readJwks')(() => JwtService.readJwks())       // yield* するものがなければアロー関数
    // usecases/ と services/ の export 関数は、必ずこの形にする（index.ts は再 export だけなので対象外）。
    // 戻り値の型（Effect.fn.Return）は書かず、推論に任せる（custom/no-return-type）。テストは対象外。
    'effect-fn': {
      meta: {
        docs: {
          description: "functions that return an Effect are written as Effect.fn('<name>')(…)",
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename)) return {}
        const layerModule =
          /(^|[\\/])src[\\/]api[\\/](usecases|services)[\\/](?!index\.tsx?$)[^\\/]+\.tsx?$/.test(
            filename,
          )
        // Effect.gen(...) か、それに .pipe(...) を付けたもの
        function isEffectGen(node) {
          if (node?.type !== 'CallExpression') return false
          if (effectMethod(node.callee) === 'gen') return true
          const callee = node.callee
          return (
            callee.type === 'MemberExpression' &&
            !callee.computed &&
            callee.property.type === 'Identifier' &&
            callee.property.name === 'pipe' &&
            isEffectGen(callee.object)
          )
        }
        function reportGen(node) {
          context.report({
            node,
            message:
              "Do not write a function that returns `Effect.gen(...)`. Use `Effect.fn('<function name>')(function* (input) { ... })`: the same generator, with the function name in stack traces and a tracing span.",
          })
        }
        function reportShape(id) {
          context.report({
            node: id,
            message: `Write \`${id.name}\` as \`export const ${id.name} = Effect.fn('${id.name}')(function* (input: z.infer<typeof ${id.name.charAt(0).toUpperCase()}${id.name.slice(1)}Input>) { ... })\`. Every exported usecase and service function has this one shape, so its failures stay in the Effect type and its name shows up in traces.`,
          })
        }
        return {
          VariableDeclarator(node) {
            if (node.id.type !== 'Identifier') return
            const effectFn = readEffectFn(node.init)
            if (effectFn === null) return
            if (effectFn.named === null) {
              context.report({
                node: node.init.callee,
                message: `Give the function its name: \`Effect.fn('${node.id.name}')(...)\`. The name appears in stack traces and names the tracing span.`,
              })
            } else if (effectFn.name !== node.id.name) {
              context.report({
                node: effectFn.named,
                message: `The name passed to \`Effect.fn\` must match the function name: \`Effect.fn('${node.id.name}')\`. A different name sends whoever reads a trace to a function that does not exist.`,
              })
            }
          },
          ExportNamedDeclaration(node) {
            if (!layerModule) return
            const declaration = node.declaration
            if (declaration?.type === 'FunctionDeclaration' && declaration.id) {
              reportShape(declaration.id)
            }
            if (declaration?.type === 'VariableDeclaration') {
              for (const declarator of declaration.declarations) {
                const init = declarator.init
                if (
                  declarator.id.type === 'Identifier' &&
                  (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression')
                ) {
                  reportShape(declarator.id)
                }
              }
            }
          },
          ReturnStatement(node) {
            if (isEffectGen(node.argument)) reportGen(node.argument)
          },
          ArrowFunctionExpression(node) {
            if (node.expression && isEffectGen(node.body)) reportGen(node.body)
          },
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type === 'MemberExpression' &&
              !callee.computed &&
              callee.property.type === 'Identifier' &&
              callee.property.name === 'pipe' &&
              readEffectFn(callee.object) !== null
            ) {
              context.report({
                node: callee.property,
                message:
                  "Do not use `.pipe` with `Effect.fn`. Pass the extra steps as additional arguments: `Effect.fn('name')(function* (input) { ... }, Effect.annotateLogs(...))`.",
              })
            }
          },
        }
      },
    },

    // 目的: 決まった値（定数）をスキーマで parse しない。値は実行前から決まっているので、検証は毎回同じ結果になる
    //       （通るか、起動のたびに必ず落ちるか）。定数はそのまま書き、複数の場所で使うなら @/api/constants に置く。
    //   NG: const ACCESS_TOKEN_MAX_AGE = SecondsSchema.parse(60 * 5)
    //   NG: const issuer = z.string().brand<'Issuer'>().parse('zod-openapi-hono-auth-effect')
    //   OK: export const ACCESS_TOKEN_MAX_AGE = 60 * 5
    //   OK: HashedPasswordSchema.parse(yield* Effect.promise(() => hash(input.password, BCRYPT_COST)))   // 実行時に決まる値
    // JSON.parse / Date.parse / URL.parse のような、スキーマではない parse は対象外。テストも対象外
    // （テストでは、ブランド付きの値を作るために parse する）。
    'no-parse-literal': {
      meta: { docs: { description: 'do not parse a value that is fixed before the program runs' } },
      create(context) {
        if (TEST_FILE.test(context.filename)) return {}
        const PARSERS = new Set(['parse', 'safeParse', 'parseAsync', 'safeParseAsync'])
        const NOT_SCHEMAS = new Set(['JSON', 'Date', 'URL'])
        // 実行前に値が決まっている式: リテラル、${} のないテンプレート、それらの計算（60 * 5）
        function isFixed(node) {
          if (!node) return false
          if (node.type === 'Literal') return true
          if (node.type === 'TemplateLiteral') return node.expressions.length === 0
          if (node.type === 'UnaryExpression') return isFixed(node.argument)
          if (node.type === 'BinaryExpression') return isFixed(node.left) && isFixed(node.right)
          if (
            node.type === 'ParenthesizedExpression' ||
            node.type === 'TSAsExpression' ||
            node.type === 'TSSatisfiesExpression'
          ) {
            return isFixed(node.expression)
          }
          return false
        }
        function isSchema(node) {
          if (node.type === 'Identifier')
            return PASCAL_CASE.test(node.name) && !NOT_SCHEMAS.has(node.name)
          return readChain(node).root === 'z'
        }
        return {
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type !== 'MemberExpression' ||
              callee.computed ||
              callee.property.type !== 'Identifier' ||
              !PARSERS.has(callee.property.name) ||
              !isSchema(callee.object) ||
              !isFixed(node.arguments[0])
            ) {
              return
            }
            context.report({
              node,
              message:
                'Do not parse a fixed value. It is known before the program runs, so validating it at run time proves nothing: write the value as it is (`export const ACCESS_TOKEN_MAX_AGE = 60 * 5`) and import it from `@/api/constants` when several modules use it.',
            })
          },
        }
      },
    },

    // 目的: backend にクラスを持ち込ませない。データは Zod で形を決めた素のオブジェクト、振る舞いは関数。
    //       AI はクラスと DI に寄りがちなので、置ける場所を失敗の型（errors/）だけにする。
    //       失敗の型は Schema.TaggedError で作る。クラス名・型引数・タグの 3 つは同じ名前にする
    //       （タグがずれると、Match.tag や `failure._tag === '…'` に書く名前とクラス名が食い違う）。
    //   NG: services/user-repository.ts で class UserRepository { ... }
    //   NG: errors/index.ts で class NotFoundError extends Error { ... }
    //   NG: errors/index.ts で class NotFoundError extends Schema.TaggedError<NotFoundError>()('NotFound', { ... }) {}
    //   OK: errors/index.ts で class NotFoundError extends Schema.TaggedError<NotFoundError>()('NotFoundError', { message: Schema.String }) {}
    'no-class': {
      meta: {
        docs: { description: 'backend may declare classes only as Schema.TaggedError in errors/' },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename)) return {}
        const inErrors = ERRORS_MODULE.test(filename)
        // `Schema.TaggedError<Self>()('Tag', { … })` の Self と Tag を返す（その形でなければ null）。
        function readTaggedError(node) {
          const sup = node.superClass
          if (sup?.type !== 'CallExpression' || sup.callee.type !== 'CallExpression') return null
          const factory = sup.callee.callee
          if (
            factory.type !== 'MemberExpression' ||
            factory.computed ||
            factory.object.type !== 'Identifier' ||
            factory.object.name !== 'Schema' ||
            factory.property.type !== 'Identifier' ||
            factory.property.name !== 'TaggedError'
          ) {
            return null
          }
          const self = sup.callee.typeArguments?.params?.[0]
          const tag = sup.arguments[0]
          return {
            self:
              self?.type === 'TSTypeReference' && self.typeName.type === 'Identifier'
                ? self.typeName.name
                : null,
            tag: tag?.type === 'Literal' && typeof tag.value === 'string' ? tag.value : null,
          }
        }
        function check(node) {
          if (!inErrors) {
            context.report({
              node,
              message:
                'Do not declare classes in the backend. Shape data with a Zod schema (plain objects) and write behaviour as functions in domain / usecase / service. The only classes are failures in errors/ (Schema.TaggedError).',
            })
            return
          }
          const tagged = readTaggedError(node)
          const name = node.id?.name ?? 'XxxError'
          if (tagged === null) {
            context.report({
              node,
              message: `Classes in errors/ must be tagged errors: \`class ${name} extends Schema.TaggedError<${name}>()('${name}', { ... }) {}\`, so the failure has a \`_tag\` that Match.tag and Match.exhaustive can see and can be raised with \`return yield* new ${name}(...)\`.`,
            })
            return
          }
          if (tagged.self !== name || tagged.tag !== name) {
            context.report({
              node,
              message: `Use the class name three times: \`class ${name} extends Schema.TaggedError<${name}>()('${name}', { ... }) {}\`. Here the type argument is \`${tagged.self ?? '?'}\` and the tag is '${tagged.tag ?? '?'}', so the name written in Match.tag / Effect.catchTag would not be the name of the class.`,
            })
          }
        }
        return { ClassDeclaration: check, ClassExpression: check }
      },
    },

    // 目的: 戻り値の型は推論に任せる。注釈を書くと、実装と注釈の 2 か所を合わせ続けることになり、
    //       zod の input から推論した型や Effect の失敗の型（E）とずれても気づきにくい。
    //   NG: export function readPost(input: …): Effect.Effect<Post, NotFoundError> { … }
    //   NG: const toKey = (id: string): string => `posts/${id}`
    //   OK: export function readPost(input: …) { … }
    //   OK: function isPost(value: unknown): value is Post { … }   // 型述語は推論できない
    //   OK: function walk(node: Node): number { … walk(child) … }  // 自分を呼ぶ関数は推論できない
    'no-return-type': {
      meta: {
        docs: {
          description:
            'leave return types to inference (type predicates and recursive functions excepted)',
        },
      },
      create(context) {
        // 関数の名前。宣言ならその名前、`const f = () => …` なら変数名。
        function nameOf(node) {
          if (node.id?.type === 'Identifier') return node.id.name
          const parent = node.parent
          if (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier')
            return parent.id.name
          return undefined
        }
        // 本文の中で、`name(...)` を呼んでいるか。
        function callsItself(node, name) {
          const stack = [node.body]
          while (stack.length > 0) {
            const current = stack.pop()
            if (current === null || typeof current !== 'object') continue
            if (Array.isArray(current)) {
              stack.push(...current)
              continue
            }
            if (
              current.type === 'CallExpression' &&
              current.callee.type === 'Identifier' &&
              current.callee.name === name
            ) {
              return true
            }
            for (const [key, value] of Object.entries(current)) {
              if (key !== 'parent' && value !== null && typeof value === 'object') stack.push(value)
            }
          }
          return false
        }
        function check(node) {
          const returnType = node.returnType
          if (!returnType) return
          if (returnType.typeAnnotation.type === 'TSTypePredicate') return
          const name = nameOf(node)
          if (name !== undefined && callsItself(node, name)) return
          context.report({
            node: returnType,
            message:
              'Do not annotate the return type; let TypeScript infer it from the implementation (and from the zod input / Effect types). Only type predicates (`x is T`) and recursive functions may keep one.',
          })
        }
        return {
          FunctionDeclaration: check,
          FunctionExpression: check,
          ArrowFunctionExpression: check,
        }
      },
    },

    // =========================================================================
    // 8. 説明と図を書く（TSDoc と mermaid のシーケンス図）
    // =========================================================================

    // 目的: backend の export 関数に TSDoc を書かせる。人も AI も、まず TSDoc を読んで関数を使う。
    //       層ごとに必要なものを決める:
    //         handlers / middleware : TSDoc があること
    //         usecases / services   : Input の項目ごとの @param input.xxx と @returns
    //         domain                : Input の項目ごとの @param input.xxx と @returns と @example（入力と出力の例。純粋関数なので書ける）
    //       引数のない関数（Effect.fn('readJwks')(() => …) など）に @param input.xxx は要らない。
    //   NG: export function makeCursor(input: z.infer<typeof MakeCursorInput>) { … }   // TSDoc なし
    //   OK: /**
    //        * ページ送りのカーソルを作る。
    //        * @param input.sortAt - 並び順の基準になる日時
    //        * @returns カーソルの文字列
    //        * @example makeCursor({ sortAt: '…', id: '…' }) // => '…_…'
    //        */
    // index.ts（まとめて export するだけ）とテストは対象外。
    'require-tsdoc': {
      meta: { docs: { description: 'exported backend functions must carry TSDoc' } },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename)) return {}
        const layer = /(^|[\\/])api[\\/](handlers|usecases|services|domain|middleware)[\\/]/.exec(
          filename,
        )?.[2]
        if (!layer) return {}
        if (layer !== 'middleware' && /(^|[\\/])index\.tsx?$/.test(filename)) return {}
        const required = {
          handlers: [],
          middleware: [],
          usecases: ['@param input.', '@returns'],
          services: ['@param input.', '@returns'],
          domain: ['@param input.', '@returns', '@example'],
        }[layer]
        // Input スキーマ（z.object({ ... }) の変数）ごとの項目名
        const inputFields = new Map()
        const pending = []
        return {
          VariableDeclarator(node) {
            if (node.id.type !== 'Identifier' || !node.init) return
            const object = readChain(node.init).calls.find((call) => call.name === 'object')
            const shape = object?.args[0]
            if (shape?.type !== 'ObjectExpression') return
            inputFields.set(
              node.id.name,
              shape.properties
                .filter(
                  (property) => property.type === 'Property' && property.key.type === 'Identifier',
                )
                .map((property) => property.key.name),
            )
          },
          ExportNamedDeclaration(node) {
            for (const { name, node: target, params } of exportedFunctions(node)) {
              // 引数のない関数に @param input. は要らない
              const tags =
                params.length === 0 ? required.filter((tag) => tag !== '@param input.') : required
              // 各 Input の項目に @param input.<項目> があるかは、スキーマを集め終わった Program:exit で見る
              if (tags.includes('@param input.')) {
                const type = params[0]?.typeAnnotation?.typeAnnotation
                const query = type?.typeArguments?.params?.[0]
                const schema = query?.type === 'TSTypeQuery' ? query.exprName?.name : undefined
                if (schema) pending.push({ node: target, name, schema })
              }
              const doc = leadingTsdoc(context, target)
              if (doc === null) {
                context.report({
                  node: target,
                  message: `\`${name}\` needs a TSDoc comment (/** … */) right above it saying what it does${tags.length > 0 ? `, plus ${tags.map((tag) => `\`${tag}\``).join(', ')} (required in ${layer})` : ''}. People and AI read the TSDoc before they read the body.`,
                })
                continue
              }
              const missing = tags.filter((tag) => !doc.includes(tag))
              if (missing.length > 0) {
                context.report({
                  node: target,
                  message: `The TSDoc of \`${name}\` is missing ${missing.map((tag) => `\`${tag}\``).join(', ')}. In ${layer}, document each Input field (\`@param input.field - …\`), what it returns (\`@returns …\`)${layer === 'domain' ? ', and an input → output example (`@example`)' : ''}.`,
                })
              }
            }
          },
          'Program:exit'() {
            for (const { node, name, schema } of pending) {
              const doc = leadingTsdoc(context, node)
              const fields = inputFields.get(schema)
              if (doc === null || !fields) continue
              const undocumented = fields.filter(
                (field) => !new RegExp(`@param input\\.${field}\\b`).test(doc),
              )
              if (undocumented.length === 0) continue
              context.report({
                node,
                message: `The TSDoc of \`${name}\` does not describe ${undocumented.map((field) => `\`input.${field}\``).join(', ')}. Add one \`@param input.<field> - …\` line for every field of \`${schema}\`, so readers (and AI) know what to pass without opening the schema.`,
              })
            }
          },
        }
      },
    },

    // 目的: handler と usecase の TSDoc に、mermaid のシーケンス図を書かせる。
    //       1 リクエストで「誰が・何を・どの順で呼ぶか」と、失敗したときの分かれ道が図で分かる。
    //   NG: /** 投稿を削除する。 */ export function deletePost(...)
    //   OK: /**
    //        * 投稿を削除する。
    //        * ```mermaid
    //        * sequenceDiagram
    //        *   participant U as usecase
    //        *   participant S as PostService
    //        *   U->>S: readPostMeta
    //        * ```
    //        */
    // 設定で handlers / usecases だけに有効にする。index.ts とテストは対象外。
    'require-sequence-diagram': {
      meta: {
        docs: {
          description:
            'handlers and usecases must include a mermaid sequence diagram in their TSDoc',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename) || /(^|[\\/])index\.tsx?$/.test(filename)) return {}
        return {
          ExportNamedDeclaration(node) {
            for (const { name, node: target } of exportedFunctions(node)) {
              const doc = leadingTsdoc(context, target) ?? ''
              if (doc.includes('```mermaid') && doc.includes('sequenceDiagram')) continue
              context.report({
                node: target,
                message: `Add a mermaid sequence diagram to the TSDoc of \`${name}\` (\`\`\`mermaid / sequenceDiagram): who calls whom, in what order, and where it branches on failure. One request is easier to review as a picture than as code.`,
              })
            }
          },
        }
      },
    },

    // 目的: usecase のシーケンス図に書いた呼び出しを、実際のコードと合わせる。呼び出しをやめたのに、
    //       図にだけ残るのを防ぐ（古い図は、読む人に「まだ呼んでいる」と思わせる）。
    //   NG: 図に `U->>S: readUserById` や `Note over U: makeAuthUser で組み立て` があるのに、関数の中で呼んでいない
    //   OK: 図の `->>` と `Note over` の先頭に書いた関数名（camelCase）が、関数の中に出てくる
    // 見るのは、メッセージの先頭の camelCase の名前だけ。日本語の説明や、戻りの矢印（`-->>`）は見ない。
    // 設定で usecases だけに有効にする。index.ts とテストは対象外。
    'sequence-diagram-calls': {
      meta: {
        docs: { description: 'calls written in a sequence diagram exist in the function body' },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename) || /(^|[\\/])index\.tsx?$/.test(filename)) return {}
        return {
          ExportNamedDeclaration(node) {
            for (const { name, node: target } of exportedFunctions(node)) {
              const doc = leadingTsdoc(context, target) ?? ''
              const body = context.sourceCode.getText(target)
              const calls = [
                ...doc.matchAll(/(?:[^-]->>\+?\w+|Note over [\w,]+): ([a-z]+[A-Z][A-Za-z0-9]*)/g),
              ].map((match) => match[1])
              for (const call of new Set(calls)) {
                if (call === name || new RegExp(`\\b${call}\\b`).test(body)) continue
                context.report({
                  node: target,
                  message: `The sequence diagram of \`${name}\` says it calls \`${call}\`, but the function body never mentions it. Update the diagram to what the code does now.`,
                })
              }
            }
          },
        }
      },
    },

    // 目的: service の TSDoc に、mermaid の図を書かせる。
    //       DB を触る service は erDiagram（触るテーブル・カラム・キー）を書く。SQL を読む前に、
    //       どのテーブルに何をするかが図で分かる。DB を触らない service（ハッシュ化・R2・JWT など）は、
    //       処理の流れが分かる図（flowchart など）でよい。
    //   NG: /** 投稿を全件読む。 */ export function readPosts(...) { … db.select() … }
    //   NG: /** … ```mermaid flowchart … ``` */ export function readPosts(...) { … db.select() … }   // erDiagram ではない
    //   OK: /** … ```mermaid erDiagram posts { string id PK "投稿 ID" } ``` */ export function readPosts(...) { … db.select() … }
    //   OK: /** … ```mermaid flowchart LR … ``` */ export function createPasswordHash(...) { … }   // DB を触らない
    // 設定で services だけに有効にする。index.ts とテストは対象外。
    'require-er-diagram': {
      meta: {
        docs: {
          description:
            'services must include a mermaid diagram in their TSDoc (erDiagram when they touch db)',
        },
      },
      create(context) {
        const filename = context.filename
        if (TEST_FILE.test(filename) || /(^|[\\/])index\.tsx?$/.test(filename)) return {}
        const text = context.sourceCode.text
        return {
          ExportNamedDeclaration(node) {
            for (const { name, node: target } of exportedFunctions(node)) {
              const doc = leadingTsdoc(context, target) ?? ''
              const touchesDb = /\bdb\s*\./.test(text.slice(target.range[0], target.range[1]))
              if (!doc.includes('```mermaid')) {
                context.report({
                  node: target,
                  message: touchesDb
                    ? `Add a mermaid ER diagram to the TSDoc of \`${name}\` (\`\`\`mermaid / erDiagram): the tables it touches, with their columns and keys. A reader should see what the query works on before reading the SQL.`
                    : `Add a mermaid diagram to the TSDoc of \`${name}\` (\`\`\`mermaid, e.g. flowchart): what goes in, what happens, what comes out.`,
                })
                continue
              }
              if (touchesDb && !doc.includes('erDiagram')) {
                context.report({
                  node: target,
                  message: `\`${name}\` touches \`db\`, so its mermaid diagram must be an \`erDiagram\`: the tables it touches, with their columns and keys.`,
                })
              }
            }
          },
        }
      },
    },

    // =========================================================================
    // 9. テストの形をそろえる
    // =========================================================================

    // 目的: E2E のテストとフックを test.describe の中に書かせる。何を守るテストかが結果の一覧で分かり、
    //       フックの効く範囲も describe で決まる。unit（Vitest）は vitest/require-top-level-describe が見るが、
    //       そのルールは Playwright の test.describe を知らないので、E2E はここで見る。
    //   NG: test('壊れた本文は 422 になる', async ({ request }) => { … })  // ファイルの直下
    //   OK: test.describe('入力の検証', () => { test('壊れた本文は 422 になる', async ({ request }) => { … }) })
    // test.use(...) のようなファイル全体の設定は直下に書いてよい。
    'e2e-test-in-describe': {
      meta: { docs: { description: 'Playwright tests and hooks live inside test.describe' } },
      create(context) {
        return {
          Program(node) {
            for (const statement of node.body) {
              if (statement.type !== 'ExpressionStatement') continue
              const member = playwrightTestMember(statement.expression)
              if (member === undefined || !PLAYWRIGHT_TEST_MEMBERS.has(member)) continue
              context.report({
                node: statement,
                message: `Wrap \`${member === null ? 'test' : `test.${member}`}(...)\` in \`test.describe('<what it protects>', () => { ... })\`. Tests and hooks must not sit at the top level of a spec file.`,
              })
            }
          },
        }
      },
    },
  },
}

// 層の barrel と、その別名の付け方（layer-namespace-alias）。
const LAYER_BARRELS = [
  { specifier: '@/api/services', dir: 'services', suffix: 'Service' },
  { specifier: '@/api/usecases', dir: 'usecases', suffix: 'UseCase' },
  { specifier: '@/api/domain', dir: 'domain', suffix: 'Domain' },
]

// モジュールが export している関数と定数の名前（ファイルごとに 1 回だけ読む）。
const moduleExportsCache = new Map()
function moduleExports(file) {
  const cached = moduleExportsCache.get(file)
  if (cached) return cached
  const text = readFileSync(file, 'utf8')
  const names = new Set(
    Array.from(
      text.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let)\s+(\w+)/g),
      (match) => match[1],
    ),
  )
  moduleExportsCache.set(file, names)
  return names
}

// Playwright の `test` から始まる呼び出しの、`test` の直後のメンバー名。
//   test('…', …)                 -> null
//   test.describe('…', …)        -> 'describe'
//   test.describe.serial('…', …) -> 'describe'
//   test.beforeEach(…)           -> 'beforeEach'
// `test` から始まらない式は undefined。
function playwrightTestMember(expression) {
  let current = expression
  let member = null
  while (current.type === 'CallExpression' || current.type === 'MemberExpression') {
    if (current.type === 'CallExpression') {
      current = current.callee
    } else {
      member = current.property.type === 'Identifier' ? current.property.name : null
      current = current.object
    }
  }
  return current.type === 'Identifier' && current.name === 'test' ? member : undefined
}

// test.describe の外に書かせない Playwright のメンバー（テストそのものとフック）。
// test.use / test.setTimeout のようなファイル全体の設定は対象外。
const PLAYWRIGHT_TEST_MEMBERS = new Set([
  null,
  'only',
  'skip',
  'fixme',
  'fail',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
])

// JSX 要素の名前（<Link> なら 'Link'、<a> なら 'a'）。<Foo.Bar> などは null。
function jsxName(openingElement) {
  return openingElement.name.type === 'JSXIdentifier' ? openingElement.name.name : null
}

// `fetch(...)` / `window.fetch(...)` / `globalThis.fetch(...)` の呼び出しか。
function isFetchCall(callee) {
  if (callee.type === 'Identifier') return callee.name === 'fetch'
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    (callee.object.name === 'window' || callee.object.name === 'globalThis') &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'fetch'
  )
}

export default plugin
