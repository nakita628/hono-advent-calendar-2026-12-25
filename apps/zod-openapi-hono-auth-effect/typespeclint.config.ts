// main.tsp の lint 設定。`tspconfig.yaml`（`typespeclint/recommended`）から読まれる。
// `tspconfig.yaml` のあるディレクトリから上に向かって最も近い `typespeclint.config.*` が使われるので、
// このファイルだけで完結する。
//
// typespeclint の組み込みルール（API 設計のチェックリスト）に、このリポジトリの約束を
// `customRules` として足している。組み込みルールも自作ルールもすべて `error`（コンパイルが失敗する）。baseline（typespeclint.baseline.json）は使わないので、
// それと比べる `breaking-change` は止めている。
//
// このファイルは Node.js の type stripping で読まれるので、型だけの import は `import type` にする。

import {
  getFormat,
  getMaxLength,
  getSourceLocation,
  isUnknownType,
  navigateProgram,
} from '@typespec/compiler'
import type {
  DecoratorApplication,
  Model,
  ModelProperty,
  Program,
  Scalar,
  Type,
} from '@typespec/compiler'
import { parse, SyntaxKind, visitChildren } from '@typespec/compiler/ast'
import type { Node } from '@typespec/compiler/ast'
import { defineConfig, defineRule } from 'typespeclint'

// ===========================================================================
// 共通の道具
// ===========================================================================

/** リント対象のアプリの `.tsp` ファイル（import したライブラリの `.tsp` は除く）。 */
function projectScripts(program: Program) {
  return [...program.sourceFiles.values()].filter(
    (script) => program.getSourceFileLocationContext(script.file).type === 'project',
  )
}

/** ノードがアプリの `.tsp` に書かれたものか。 */
function isInProject(program: Program, node: Node | undefined) {
  if (node === undefined) {
    return false
  }
  const location = getSourceLocation(node)
  if (location.isSynthetic === true) {
    return false
  }
  return projectScripts(program).some((script) => script.file.path === location.file.path)
}

/** アプリ内の `model Foo { ... }` 宣言ならその AST ノード。モデル式やテンプレートのインスタンスは `undefined`。 */
function projectModelStatement(program: Program, model: Model) {
  const node = model.node
  return node !== undefined && node.kind === SyntaxKind.ModelStatement && isInProject(program, node)
    ? node
    : undefined
}

/**
 * デコレーターを名前（`statusCode` / `body` など）で探す。
 * `@typespec/http` の関数の同一性で比べると、物理コピーが違うときに一致しなくなるので名前で比べる。
 */
function findDecorator(type: Type, name: string) {
  if (!('decorators' in type)) {
    return undefined
  }
  return type.decorators.find(
    (application) =>
      application.definition?.name === `@${name}` || application.decorator.name === `$${name}`,
  )
}

function hasDecorator(type: Type, name: string) {
  return findDecorator(type, name) !== undefined
}

/** デコレーターの第 1 引数。文字列のときだけ返す。 */
function stringArgument(application: DecoratorApplication) {
  const value = application.args[0]?.jsValue
  return typeof value === 'string' ? value : undefined
}

/** `@header` プロパティのヘッダ名（引数が無ければプロパティ名）。`@header` でなければ `undefined`。 */
function headerName(property: ModelProperty) {
  const header = findDecorator(property, 'header')
  return header === undefined ? undefined : (stringArgument(header) ?? property.name)
}

/** モデルの `@statusCode` / `@header` / `@body` プロパティ。1 つでもあればレスポンスの封筒。 */
function envelopeProperties(model: Model) {
  return [...model.properties.values()].filter(
    (property) =>
      hasDecorator(property, 'statusCode') ||
      hasDecorator(property, 'header') ||
      hasDecorator(property, 'body'),
  )
}

/** スプレッドや `is` でコピーされたものではなく、そのモデル自身で宣言されたプロパティか。 */
function isOwnProperty(property: ModelProperty) {
  return property.node !== undefined && property.node.parent === property.model?.node
}

/** `op foo(a: string, b: int32)` の引数リスト（AST 上はモデル式）か。 */
function isOperationParameterList(node: Node) {
  const parent = node.parent
  return (
    parent !== undefined &&
    parent.kind === SyntaxKind.OperationSignatureDeclaration &&
    parent.parameters === node
  )
}

/** ユニオンなら各バリアントの型、そうでなければその型だけ。 */
function unwrapUnion(type: Type) {
  return type.kind === 'Union' ? [...type.variants.values()].map((variant) => variant.type) : [type]
}

/** 名前の先頭にある動詞（先頭大文字で一致）。`ReadTodo` なら `read`。 */
function findVerbPrefix(name: string, verbs: readonly string[]) {
  return verbs.find((verb) => name.startsWith(`${verb.slice(0, 1).toUpperCase()}${verb.slice(1)}`))
}

/** 配列モデルか。`Array<T>` も `T[]` も `integer` をキーにしたモデルになる。 */
// 型ガード（呼び出し側で type を Model に絞り込む）なので、戻り値の型を書く
function isArrayModel(type: Type): type is Model {
  return type.kind === 'Model' && type.indexer?.key.name === 'integer'
}

// 各ルールのコメントは次の形で書く（例はどれも `@service namespace Demo;` の中の断片）:
//   1 行目: 何を禁止・要求するか
//   続き:   なぜか（生成されるコード・ドキュメントで何が困るか）
//   NG:     報告される書き方
//   OK:     報告されない書き方

// ===========================================================================
// OpenAPI への出力で、情報が落ちる・壊れる書き方
// ===========================================================================

/**
 * `//` と `/* *\/` のコメントを禁止し、`/** *\/` で書かせる。
 * OpenAPI の description になるのは `/** *\/` だけで、`//` は zod スキーマにも `api.md` にも載らない。
 *
 * NG:
 * ```tsp
 * model User {
 *   // 表示名
 *   name: string;
 * }
 * ```
 *
 * OK:
 * ```tsp
 * model User {
 *   /** 表示名 *\/
 *   name: string;
 * }
 * ```
 */
const noLineComment = defineRule()({
  name: 'no-line-comment',
  description: 'Requires `/** ... */` doc comments instead of `//` and `/* ... */` comments.',
  defaults: {},
  run({ program, report }) {
    for (const script of projectScripts(program)) {
      // コンパイラは `comments: true` 無しでパースするので、ここでパースし直す。
      const { comments } = parse(script.file.text, { comments: true })
      for (const comment of comments) {
        // `/** */` もパーサー上は BlockComment なので、先頭の文字で見分ける。
        const isDocComment =
          comment.kind === SyntaxKind.BlockComment &&
          script.file.text.startsWith('/**', comment.pos)
        if (!isDocComment) {
          report(
            { file: script.file, pos: comment.pos, end: comment.end },
            'This comment is not reflected in the OpenAPI document. Write it as a `/** ... */` doc comment so it reaches the OpenAPI description, the generated schemas and api.md.',
          )
        }
      }
    }
  },
})

/**
 * レスポンスヘッダを spec に書かない（`contentType` だけは可）。
 * レスポンスヘッダがあると OpenAPI ドキュメントの生成（`getOpenAPI31Document()`）が例外を投げる。
 * ヘッダは handler で付ける。op の引数の `@header`（リクエストヘッダ）は対象外。
 *
 * NG:
 * ```tsp
 * op login(): {
 *   @statusCode statusCode: 200;
 *   @header("Set-Cookie") setCookie: string;
 *   @body body: User;
 * };
 * ```
 *
 * OK:
 * ```tsp
 * op login(): {
 *   @statusCode statusCode: 200;
 *   @body body: User;
 * };
 * ```
 */
const noResponseHeader = defineRule<{ allow: string[] }>()({
  name: 'no-response-header',
  description:
    'Forbids response headers other than `contentType`, which break OpenAPI document generation.',
  category: 'responses',
  defaults: { allow: ['contentType'] },
  run({ program, options, report }) {
    navigateProgram(program, {
      model(model) {
        const isResponse = [...model.properties.values()].some((property) =>
          hasDecorator(property, 'statusCode'),
        )
        if (!isInProject(program, model.node) || !isResponse) {
          return
        }
        for (const property of model.properties.values()) {
          const name = headerName(property)
          if (
            name === undefined ||
            options.allow.includes(property.name) ||
            options.allow.includes(name)
          ) {
            continue
          }
          report(
            property,
            `Response header "${name}" is declared in the spec. Generating the OpenAPI document (\`getOpenAPI31Document()\`) then throws — set the header in the handler instead.`,
          )
        }
      },
    })
  },
})

/**
 * 封筒（`@statusCode` / `@header` / `@body` を持つモデル）に `@example` を付けない。
 * example はモデルの全プロパティから作られるので、`statusCode` などが混ざる。`@body` の参照先に付ける。
 *
 * NG:
 * ```tsp
 * model User {
 *   name: string;
 * }
 * @example(#{ statusCode: 200, body: #{ name: "alice" } })
 * model UserResponse {
 *   @statusCode statusCode: 200;
 *   @body body: User;
 * }
 * ```
 *
 * OK:
 * ```tsp
 * @example(#{ name: "alice" })
 * model User {
 *   name: string;
 * }
 * model UserResponse {
 *   @statusCode statusCode: 200;
 *   @body body: User;
 * }
 * ```
 */
const noExampleOnEnvelope = defineRule()({
  name: 'no-example-on-envelope',
  description:
    'Forbids `@example` on response envelope models, where it leaks `@statusCode` / `@header` into the example.',
  category: 'responses',
  defaults: {},
  run({ analysis, report }) {
    for (const model of analysis.models) {
      const example = findDecorator(model, 'example')
      const envelope = envelopeProperties(model)
      if (example === undefined || envelope.length === 0) {
        continue
      }
      const properties = envelope.map((property) => `\`${property.name}\``).join(' / ')
      report(
        example.node ?? model,
        `Model "${model.name}" carries @example and declares ${properties}. The example would include them; move @example onto the body model instead.`,
      )
    }
  },
})

// ===========================================================================
// 命名
// ===========================================================================

/**
 * op の名前から作ったモデル名（`ReadPostResponse` など）を禁止する。
 * 同じ形のスキーマが op ごとに増え、名前から中身がわからなくなる。
 * リクエストボディ（`CreatePostRequest` など）は他に名前が無いので対象外（`allowSuffixes`）。
 *
 * NG:
 * ```tsp
 * model ReadPostResponse {
 *   id: string;
 *   text: string;
 * }
 * op read(): ReadPostResponse;
 * ```
 *
 * OK:
 * ```tsp
 * model Post {
 *   id: string;
 *   text: string;
 * }
 * op read(): Post;
 * model CreatePostRequest {
 *   text: string;
 * }
 * ```
 */
const noOperationDerivedModelName = defineRule<{ verbs: string[]; allowSuffixes: string[] }>()({
  name: 'no-operation-derived-model-name',
  description: 'Forbids model names derived from the operation that returns them.',
  category: 'models',
  defaults: {
    verbs: ['read', 'create', 'update', 'delete'],
    allowSuffixes: ['Request', 'Input', 'Body'],
  },
  run({ program, analysis, options, report }) {
    for (const model of analysis.models) {
      if (
        projectModelStatement(program, model) === undefined ||
        options.allowSuffixes.some((suffix) => model.name.endsWith(suffix))
      ) {
        continue
      }
      const verb = findVerbPrefix(model.name, options.verbs)
      // 動詞の後ろが大文字で始まる名前だけが `<動詞><リソース>`。`Update` 単体や `Reader` は名詞。
      const rest = verb === undefined ? '' : model.name.slice(verb.length)
      if (!/^[A-Z][a-zA-Z0-9]*$/u.test(rest)) {
        continue
      }
      const suggestion = rest.replace(/(Response|Result|Output)$/u, '')
      report(
        model,
        `Model "${model.name}" is named after an operation. Return the payload model directly and name it for what it holds — \`${suggestion}\` — instead.`,
      )
    }
  },
})

/**
 * `***Response` という名前は封筒（`@statusCode` / `@body` を持つモデル）だけに使う。
 * 中身のモデルは中身で名付ける。ドメインの言葉としての Response（`SurveyResponse` など）は `allow` で許可。
 * 動詞で始まる名前は `no-operation-derived-model-name` に任せる。
 *
 * NG:
 * ```tsp
 * model PostResponse {
 *   id: string;
 *   text: string;
 * }
 * ```
 *
 * OK:
 * ```tsp
 * model Post {
 *   id: string;
 *   text: string;
 * }
 * model PostCreatedResponse {
 *   @statusCode statusCode: 201;
 *   @body body: Post;
 * }
 * ```
 */
const responseSuffixEnvelopeOnly = defineRule<{ allow: string[]; verbs: string[] }>()({
  name: 'response-suffix-envelope-only',
  description: 'Reserves the `***Response` suffix for models carrying @statusCode / @body.',
  category: 'models',
  defaults: {
    allow: ['FormResponse', 'SurveyResponse', 'PollResponse', 'QuizResponse', 'HarResponse'],
    verbs: ['read', 'create', 'update', 'delete'],
  },
  run({ program, analysis, options, report }) {
    for (const model of analysis.models) {
      if (
        projectModelStatement(program, model) === undefined ||
        !model.name.endsWith('Response') ||
        options.allow.includes(model.name) ||
        envelopeProperties(model).length > 0 ||
        findVerbPrefix(model.name, options.verbs) !== undefined
      ) {
        continue
      }
      report(
        model,
        `Model "${model.name}" is not a response envelope (it has no @statusCode / @body), so the \`Response\` suffix says nothing about it. Name it for the payload it holds.`,
      )
    }
  },
})

/** `Albums` -> `Album`、`ItemSummaries` -> `ItemSummary`。それ以外はそのまま。 */
function singularize(name: string) {
  if (name.endsWith('ies')) {
    return `${name.slice(0, -3)}y`
  }
  return name.endsWith('s') && !name.endsWith('ss') ? name.slice(0, -1) : name
}

/**
 * 配列は `***List` という名前のモデルにする。
 * 名前の無い `Post[]` だと、usecase で検証に使う `***ListSchema` が生成されない。
 *
 * NG:
 * ```tsp
 * model Posts is Array<Post>;
 * op list(): Post[];
 * ```
 *
 * OK:
 * ```tsp
 * model PostList is Array<Post>;
 * op list(): PostList;
 * ```
 */
const listModelNaming = defineRule()({
  name: 'list-model-naming',
  description: 'Requires array models to be declared and named `***List`.',
  category: 'models',
  defaults: {},
  run({ program, analysis, report }) {
    /** 名前の無い配列（`Todo[]`）がペイロードに使われていれば報告する。 */
    function checkBareArray(name: string, type: Type, target: Type) {
      // `model TodoList is Array<Todo>;` は自分の名前を持つ。`Todo[]` の名前は `Array`。
      if (!isArrayModel(type) || type.name !== 'Array') {
        return
      }
      const item = type.indexer?.value
      const itemName = item !== undefined && 'name' in item ? String(item.name) : 'Item'
      report(
        target,
        `${name} is a bare array. Declare \`model ${itemName}List is Array<${itemName}>;\` and use that, so there is a named schema to validate against.`,
      )
    }

    for (const model of analysis.models) {
      if (
        projectModelStatement(program, model) !== undefined &&
        isArrayModel(model) &&
        !model.name.endsWith('List')
      ) {
        report(
          model,
          `Array model "${model.name}" should be named "${singularize(model.name)}List". A list is \`***List\`, so the generated schema reads as one.`,
        )
      }
    }
    navigateProgram(program, {
      modelProperty(property) {
        if (
          isInProject(program, property.node) &&
          isOwnProperty(property) &&
          hasDecorator(property, 'body')
        ) {
          checkBareArray(`Property "${property.name}"`, property.type, property)
        }
      },
    })
    for (const operation of analysis.operations) {
      for (const type of unwrapUnion(operation.returnType)) {
        checkBareArray(`Operation "${operation.name}"`, type, operation)
      }
    }
  },
})

/**
 * どの op にも `@operationId` を付ける。
 * 生成ルート・hook・RPC・usecase の名前がここから決まる。無いとルートから名前が作られ、実装とずれる。
 *
 * NG:
 * ```tsp
 * @get
 * @route("/posts/{postId}")
 * op read(@path postId: string): Post;
 * ```
 *
 * OK:
 * ```tsp
 * @get
 * @route("/posts/{postId}")
 * @operationId("readPost")
 * op read(@path postId: string): Post;
 * ```
 */
const requireOperationId = defineRule()({
  name: 'require-operation-id',
  description: 'Requires @operationId on every operation.',
  category: 'operations',
  defaults: {},
  run({ analysis, report }) {
    for (const operation of analysis.operations) {
      if (!hasDecorator(operation, 'operationId')) {
        report(
          operation,
          `Operation "${operation.name}" has no @operationId. Add one — it names the generated route, the hook, the usecase and the service.`,
        )
      }
    }
  },
})

/**
 * `@operationId` を決まった動詞（`read` / `list` / `create` / `update` / `delete`）で始める。
 * usecase と service の名前はここから取るので、`get` / `fetch` などの言い方を増やさない。
 *
 * NG:
 * ```tsp
 * @operationId("getPost")
 * op read(@path postId: string): Post;
 * ```
 *
 * OK:
 * ```tsp
 * @operationId("readPost")
 * op read(@path postId: string): Post;
 * ```
 */
const operationIdNaming = defineRule<{ verbs: string[] }>()({
  name: 'operation-id-naming',
  description:
    'Requires @operationId to start with `read` / `list` / `create` / `update` / `delete`.',
  category: 'operations',
  defaults: { verbs: ['read', 'list', 'create', 'update', 'delete'] },
  run({ analysis, options, report }) {
    for (const operation of analysis.operations) {
      const decorator = findDecorator(operation, 'operationId')
      const operationId = decorator === undefined ? undefined : stringArgument(decorator)
      if (operationId === undefined || options.verbs.some((verb) => operationId.startsWith(verb))) {
        continue
      }
      const verbs = options.verbs.map((verb) => `\`${verb}\``).join(' / ')
      report(
        decorator?.node ?? operation,
        `@operationId "${operationId}" does not start with ${verbs}. The usecase and the service take their name from it, so keep to those verbs.`,
      )
    }
  },
})

// ===========================================================================
// ドキュメント
// ===========================================================================

/**
 * 説明は `@doc("...")` ではなく `/** ... *\/` で書く。
 * 出力は同じなので、このリポジトリで使っているコメントの書き方に統一する。
 *
 * NG:
 * ```tsp
 * @doc("投稿")
 * model Post {
 *   text: string;
 * }
 * ```
 *
 * OK:
 * ```tsp
 * /** 投稿 *\/
 * model Post {
 *   text: string;
 * }
 * ```
 */
const noDocDecorator = defineRule()({
  name: 'no-doc-decorator',
  description: 'Requires `/** ... */` doc comments instead of the @doc decorator.',
  defaults: {},
  run({ program, report }) {
    // `model B is A` は A のデコレーターをコピーするので、同じ `@doc` を 2 回報告しないようにする。
    const reported = new Set<Node>()

    function check(name: string, type: Type) {
      const node = findDecorator(type, 'doc')?.node
      if (
        isInProject(program, type.node) &&
        node !== undefined &&
        node.kind === SyntaxKind.DecoratorExpression &&
        !reported.has(node)
      ) {
        reported.add(node)
        report(
          node,
          `"${name}" is documented with @doc. Write it as a \`/** ... */\` doc comment instead.`,
        )
      }
    }

    navigateProgram(program, {
      model: (type) => {
        check(type.name, type)
      },
      modelProperty(type) {
        if (isOwnProperty(type)) {
          check(type.name, type)
        }
      },
      enum: (type) => {
        check(type.name, type)
      },
      union: (type) => {
        check(type.name ?? '(anonymous union)', type)
      },
      interface: (type) => {
        check(type.name, type)
      },
      operation: (type) => {
        check(type.name, type)
      },
      scalar: (type) => {
        check(type.name, type)
      },
    })
  },
})

// ===========================================================================
// TypeSpec 一般
// ===========================================================================

/** `unknown` / `unknown[]` / `Record<unknown>` ならその表示名。それ以外は `undefined`。 */
function describeUnknown(type: Type) {
  if (isUnknownType(type)) {
    return 'unknown'
  }
  if (type.kind !== 'Model' || type.indexer === undefined || !isUnknownType(type.indexer.value)) {
    return undefined
  }
  return type.indexer.key.name === 'integer' ? 'unknown[]' : 'Record<unknown>'
}

/**
 * `unknown` を禁止する。
 * 生成される zod スキーマが何も検証しなくなり、クライアントでは `any` になる。
 *
 * NG:
 * ```tsp
 * model Post {
 *   meta: unknown;
 *   attrs: Record<unknown>;
 * }
 * ```
 *
 * OK:
 * ```tsp
 * model Post {
 *   meta: PostMeta;
 *   attrs: Record<string>;
 * }
 * ```
 */
const noUnknownType = defineRule()({
  name: 'no-unknown-type',
  description: 'Forbids `unknown`, which erases validation in the generated schema.',
  category: 'properties',
  defaults: {},
  run({ program, report }) {
    function check(name: string, type: Type, target: Type) {
      const typeName = describeUnknown(type)
      if (isInProject(program, target.node) && typeName !== undefined) {
        report(
          target,
          `"${name}" is typed as \`${typeName}\`. Give it a concrete type so the generated schema keeps validating.`,
        )
      }
    }

    navigateProgram(program, {
      modelProperty(property) {
        if (isOwnProperty(property)) {
          check(property.name, property.type, property)
        }
      },
      operation(operation) {
        check(`${operation.name}()`, operation.returnType, operation)
      },
    })
  },
})

/**
 * プロパティも継承元も無いモデルを禁止する。
 * 何でも通るスキーマになり、読む人にも何も伝わらない。
 *
 * NG:
 * ```tsp
 * model Post {}
 * ```
 *
 * OK:
 * ```tsp
 * model Post {
 *   id: string;
 * }
 * model PinnedPost extends Post {}
 * ```
 */
const noEmptyModel = defineRule()({
  name: 'no-empty-model',
  description: 'Forbids models with no properties and no `extends` / `is`.',
  category: 'models',
  defaults: {},
  run({ program, analysis, report }) {
    for (const model of analysis.models) {
      const node = projectModelStatement(program, model)
      if (
        node !== undefined &&
        node.is === undefined &&
        node.extends === undefined &&
        node.properties.length === 0
      ) {
        report(
          model,
          `Model "${model.name}" is empty. Give it properties, or say what it is with \`extends\` / \`is\`.`,
        )
      }
    }
  },
})

/**
 * 中身がスプレッド 1 個だけのモデルは `is` で書く。
 * スプレッドはプロパティをコピーするだけで、元のモデルとの関係やデコレーターが消える。
 *
 * NG:
 * ```tsp
 * model AuthUser {
 *   ...User;
 * }
 * ```
 *
 * OK:
 * ```tsp
 * model AuthUser is User;
 * ```
 */
const preferIsOverSpread = defineRule()({
  name: 'prefer-is-over-spread',
  description: 'Requires `is` on models whose whole body is a single spread.',
  category: 'models',
  defaults: {},
  run({ program, analysis, report }) {
    for (const model of analysis.models) {
      const node = projectModelStatement(program, model)
      if (node === undefined || node.is !== undefined || node.extends !== undefined) {
        continue
      }
      const [only] = node.properties
      if (node.properties.length !== 1 || only?.kind !== SyntaxKind.ModelSpreadProperty) {
        continue
      }
      const location = getSourceLocation(only.target)
      const target = location.file.text.slice(location.pos, location.end)
      report(
        model,
        `Model "${model.name}" only spreads another model. Write \`model ${model.name} is ${target};\` to keep the relationship and the decorators.`,
      )
    }
  },
})

/**
 * インラインモデル（`{ ... }`）の入れ子を `maxDepth` 段までにする。
 * 入れ子にすると名前の無いスキーマが重なり、生成コードで名前を付けて扱えない。
 * op の戻り値に書く封筒 `{ @statusCode ...; @body ... }` は 1 段。op の引数リストは数えない。
 *
 * NG:
 * ```tsp
 * model Post {
 *   author: {
 *     profile: {
 *       name: string;
 *     };
 *   };
 * }
 * ```
 *
 * OK:
 * ```tsp
 * model Profile {
 *   name: string;
 * }
 * model Author {
 *   profile: Profile;
 * }
 * model Post {
 *   author: Author;
 * }
 * ```
 */
const noDeepInlineModel = defineRule<{ maxDepth: number }>()({
  name: 'no-deep-inline-model',
  description: 'Limits how deeply inline (anonymous) models may nest.',
  category: 'models',
  defaults: { maxDepth: 1 },
  run({ program, options, report }) {
    // インラインモデルは名前の無い型なので、書かれた場所を知るために AST を歩く。
    function visit(node: Node, depth: number) {
      let nextDepth = depth
      if (node.kind === SyntaxKind.ModelExpression && !isOperationParameterList(node)) {
        nextDepth = depth + 1
        // 上限を最初に超えた段だけ報告する。
        if (nextDepth === options.maxDepth + 1) {
          report(
            node,
            `Inline model is nested ${nextDepth} levels deep (max ${options.maxDepth}). Extract it into a named model.`,
          )
        }
      }
      visitChildren(node, (child) => {
        visit(child, nextDepth)
      })
    }

    for (const script of projectScripts(program)) {
      visitChildren(script, (child) => {
        visit(child, 0)
      })
    }
  },
})

// ===========================================================================
// 入力とエラー
// ===========================================================================

/** `HttpPart<T>` なら `T`、それ以外はそのまま。multipart の各項目の型を取り出す。 */
function unwrapHttpPart(type: Type) {
  if (type.kind !== 'Model' || type.name !== 'HttpPart') {
    return type
  }
  const [arg] = type.templateMapper?.args ?? []
  return arg !== undefined && arg.entityKind === 'Type' ? arg : type
}

/** `string` を元にした scalar か（`scalar username extends string` も含む）。 */
// 再帰しているので、戻り値の型を書く（書かないと推論できない）
function isStringScalar(type: Scalar): boolean {
  return (
    type.name === 'string' || (type.baseScalar !== undefined && isStringScalar(type.baseScalar))
  )
}

/** 長さが決まっている文字列か。`@maxLength` か、長さの決まった `@format`（cuid2 など）を、scalar の元までたどって探す。 */
// 再帰しているので、戻り値の型を書く（書かないと推論できない）
function isBoundedScalar(program: Program, type: Scalar | undefined, formats: string[]): boolean {
  if (type === undefined) {
    return false
  }
  const format = getFormat(program, type)
  return (
    getMaxLength(program, type) !== undefined ||
    (format !== undefined && formats.includes(format)) ||
    isBoundedScalar(program, type.baseScalar, formats)
  )
}

/** op の入力になるプロパティ。引数そのものと、本文のモデル（JSON / multipart）のプロパティ。 */
function inputProperties(operation: { parameters: Model }) {
  return [...operation.parameters.properties.values()].flatMap((parameter) => {
    const type = parameter.type
    return type.kind === 'Model' && type.name !== 'HttpPart' && type.indexer === undefined
      ? [...type.properties.values()]
      : [parameter]
  })
}

/**
 * op の入力（path / query / header の引数と、リクエスト本文のプロパティ）の文字列に、上限を必ず付ける。
 * 上限の無い文字列は、巨大なリクエストで Workers の CPU とメモリを使い切らせる入口になる。
 * `@maxLength` は生成する zod スキーマの `.max()` になり、DB に入る前に境界で止まる。
 * scalar に付けた `@maxLength` も数える。長さの決まった `@format`（`formats`。既定は cuid2）なら不要。
 *
 * NG:
 * ```tsp
 * op get(@query url: string): LinkPreview;
 * ```
 *
 * OK:
 * ```tsp
 * op get(@maxLength(2048) @query url: string): LinkPreview;
 * ```
 */
const inputStringMaxLength = defineRule<{ formats: string[] }>()({
  name: 'input-string-max-length',
  description: 'Requires @maxLength on every string an operation accepts.',
  category: 'parameters',
  defaults: { formats: ['cuid2'] },
  run({ program, analysis, options, report }) {
    const reported = new Set<ModelProperty>()
    for (const operation of analysis.operations) {
      for (const property of inputProperties(operation)) {
        const type = unwrapHttpPart(property.type)
        const strings = unwrapUnion(type).filter(
          (variant): variant is Scalar => variant.kind === 'Scalar' && isStringScalar(variant),
        )
        if (
          strings.length === 0 ||
          reported.has(property) ||
          getMaxLength(program, property) !== undefined ||
          options.formats.includes(getFormat(program, property) ?? '') ||
          strings.every((scalar) => isBoundedScalar(program, scalar, options.formats))
        ) {
          continue
        }
        reported.add(property)
        report(
          property,
          `Input "${property.name}" of ${operation.name}() is a string with no upper bound. Add @maxLength or a fixed-length @format (${options.formats.join(' / ')}), here or on its scalar, so the generated schema rejects oversized input at the boundary.`,
        )
      }
    }
  },
})

/** レスポンスのステータスコード（`@statusCode statusCode: 404` の 404）。 */
function statusCodes(operation: { returnType: Type }) {
  return unwrapUnion(operation.returnType).flatMap((type) => {
    if (type.kind !== 'Model') {
      return []
    }
    return [...type.properties.values()].flatMap((property) =>
      hasDecorator(property, 'statusCode') && property.type.kind === 'Number'
        ? [property.type.value]
        : [],
    )
  })
}

/**
 * どの op にも 500 を、入力を受け取る op には 422 を書く。
 * `app.onError` はどの op でも 500 を返し、OpenAPIHono の defaultHook は入力の検証に失敗すると 422 を返す。
 * spec に書かないと、生成される hooks の型にその失敗が出ず、画面側で扱い漏れる。
 *
 * NG:
 * ```tsp
 * op get(@path postId: postId): Post | NotFoundProblemResponse;
 * ```
 *
 * OK:
 * ```tsp
 * op get(@path postId: postId):
 *   | Post
 *   | NotFoundProblemResponse
 *   | ValidationProblemResponse
 *   | InternalServerProblemResponse;
 * ```
 */
const standardErrorResponses = defineRule()({
  name: 'standard-error-responses',
  description: 'Requires 500 on every operation and 422 on operations that accept input.',
  category: 'responses',
  defaults: {},
  run({ analysis, report }) {
    for (const operation of analysis.operations) {
      const codes = statusCodes(operation)
      const required = operation.parameters.properties.size > 0 ? [422, 500] : [500]
      const missing = required.filter((code) => !codes.includes(code))
      if (missing.length > 0) {
        report(
          operation,
          `Operation "${operation.name}" does not declare ${missing.join(' / ')}. app.onError always returns 500 and validation failures return 422, so list them (ValidationProblemResponse / InternalServerProblemResponse) for the generated hooks to type them.`,
        )
      }
    }
  },
})

/**
 * レスポンスの 1 つ分のステータスコード。`@statusCode` がなければ HTTP ライブラリと同じく
 * モデルは 200、`void` は 204 とみなす。`extends` した親モデルの `@statusCode` も見る。
 */
function responseStatusCode(type: Type): number | undefined {
  if (type.kind === 'Intrinsic' && type.name === 'void') {
    return 204
  }
  if (type.kind !== 'Model') {
    return undefined
  }
  for (let model: Model | undefined = type; model !== undefined; model = model.baseModel) {
    for (const property of model.properties.values()) {
      if (hasDecorator(property, 'statusCode') && property.type.kind === 'Number') {
        return property.type.value
      }
    }
  }
  return 200
}

/**
 * op の戻り値のレスポンスは、ステータスコードの小さい順（2xx → 3xx → 4xx → 5xx）に並べる。
 * spec を上から読むと成功から失敗の順になり、生成される routes / api.md の並びもそろう。
 *
 * NG:
 * ```tsp
 * op create(@body body: CreatePostRequest):
 *   | Post
 *   | TooManyRequestsProblemResponse
 *   | ValidationProblemResponse
 *   | InternalServerProblemResponse;
 * ```
 *
 * OK:
 * ```tsp
 * op create(@body body: CreatePostRequest):
 *   | Post
 *   | ValidationProblemResponse
 *   | TooManyRequestsProblemResponse
 *   | InternalServerProblemResponse;
 * ```
 */
const responseStatusOrder = defineRule()({
  name: 'response-status-order',
  description:
    'Requires the responses of an operation to be listed in ascending status code order.',
  category: 'responses',
  defaults: {},
  run({ analysis, report }) {
    for (const operation of analysis.operations) {
      const codes = unwrapUnion(operation.returnType).flatMap((type) => {
        const code = responseStatusCode(type)
        return code === undefined ? [] : [code]
      })
      const sorted = codes.toSorted((a, b) => a - b)
      if (codes.some((code, index) => code !== sorted[index])) {
        report(
          operation,
          `Responses of ${operation.name}() are listed as ${codes.join(', ')}. List them in ascending status code order (${sorted.join(', ')}): 2xx, then 3xx, 4xx and 5xx.`,
        )
      }
    }
  },
})

/**
 * 共通のエラーレスポンス（`@error` を付けたモデル）は、ステータスコードの小さい順に宣言する。
 * op のレスポンスの並び（`response-status-order`）と同じ順になり、spec の中で探しやすい。
 * 同じコード（403 が 2 つなど）どうしの順は問わない。
 *
 * NG:
 * ```tsp
 * @error model ValidationProblemResponse { @statusCode statusCode: 422; ... }
 * @error model BadRequestProblemResponse { @statusCode statusCode: 400; ... }
 * ```
 *
 * OK:
 * ```tsp
 * @error model BadRequestProblemResponse { @statusCode statusCode: 400; ... }
 * @error model ValidationProblemResponse { @statusCode statusCode: 422; ... }
 * ```
 */
const errorResponseOrder = defineRule()({
  name: 'error-response-order',
  description: 'Requires @error response models to be declared in ascending status code order.',
  category: 'responses',
  defaults: {},
  run({ program, analysis, report }) {
    const declared = analysis.models
      .flatMap((model) => {
        const node = projectModelStatement(program, model)
        const code = responseStatusCode(model)
        return node !== undefined && hasDecorator(model, 'error') && code !== undefined
          ? [{ model, code, position: node.pos }]
          : []
      })
      .toSorted((a, b) => a.position - b.position)
    for (const [index, current] of declared.entries()) {
      const previous = declared[index - 1]
      if (previous !== undefined && previous.code > current.code) {
        report(
          current.model,
          `Error response "${current.model.name}" (${current.code}) is declared after "${previous.model.name}" (${previous.code}). Declare @error response models in ascending status code order: ${declared
            .map((entry) => entry.code)
            .toSorted((a, b) => a - b)
            .join(', ')}.`,
        )
      }
    }
  },
})

export default defineConfig({
  extends: ['recommended'],
  // 組み込みルール（チェックリストの各区分）はすべて error。今の main.tsp は全部守っているので、
  // 崩れたらコンパイルを止める。意図した違反は宣言の位置で `#suppress` に理由を書く。
  categories: {
    evolution: 'error',
    security: 'error',
    flows: 'error',
    models: 'error',
    properties: 'error',
    operations: 'error',
    parameters: 'error',
    responses: 'error',
  },
  customRules: [
    noLineComment,
    noResponseHeader,
    noExampleOnEnvelope,
    noOperationDerivedModelName,
    responseSuffixEnvelopeOnly,
    listModelNaming,
    requireOperationId,
    operationIdNaming,
    noDocDecorator,
    noUnknownType,
    noEmptyModel,
    preferIsOverSpread,
    noDeepInlineModel,
    inputStringMaxLength,
    standardErrorResponses,
    responseStatusOrder,
    errorResponseOrder,
  ],
  rules: {
    // 公開済みの版を持たないので、baseline と比べる互換性チェックはしない。
    'breaking-change': 'off',

    // 説明の無い op の引数・レスポンスを止める。OpenAPI の description と api.md に載るのはここだけ。
    // NG: op get(@path postId: postId): ...
    // OK: op get(/** 取得する投稿の ID *\/ @path postId: postId): ...
    'parameter-documented': 'error',
    // NG: op remove(...): { @statusCode statusCode: 204; } | ...   // 204 の説明が無い
    // OK: @returnsDoc("投稿を削除した（本文なし）") op remove(...): { @statusCode statusCode: 204; } | ...
    'response-documented': 'error',

    // ペイロードのモデルに @example を付ける（api.md の例になる）。
    // NG: model CreateSessionRequest { email: email; password: Password; }
    // OK: @example(#{ email: "taro@example.com", password: "correct-horse-battery-staple" }) model CreateSessionRequest { ... }
    'example-required': 'error',
    // 規格のあるデータ（通貨 ISO 4217・国 ISO 3166-1・電話番号 E.164 など）を自由な文字列にしない。
    // NG: currency: string;
    // OK: @pattern("^[A-Z]{3}$") currency: string;  // ISO 4217
    'standard-format': 'error',

    // エラーは RFC 9457 problem details。`type` は `/problems/<slug>`。
    // NG: 404 の body が `{ message: string }` / `type: "not_found"`
    // OK: `NotFoundProblemResponse`（`contentType: "application/problem+json"`、body の `NotFoundProblem` に
    //     `type: "/problems/not-found"` / `title` / `status` / `detail` / `instance`）
    'response-problem-details': ['error', { typePattern: '^/problems/[a-z0-9]+(-[a-z0-9]+)*$' }],
    // どの op も成功と失敗のレスポンスを 1 つ以上返す。
    // NG: op read(@path postId: postId): Post;
    // OK: op read(@path postId: postId): Post | NotFoundProblemResponse;
    'operation-responses': 'error',

    'no-line-comment': 'error',
    'no-response-header': 'error',
    'no-example-on-envelope': 'error',
    'no-operation-derived-model-name': 'error',
    'response-suffix-envelope-only': 'error',
    'list-model-naming': 'error',
    'require-operation-id': 'error',
    'operation-id-naming': 'error',
    'no-doc-decorator': 'error',
    'no-unknown-type': 'error',
    'no-empty-model': 'error',
    'prefer-is-over-spread': 'error',
    'no-deep-inline-model': 'error',
    'input-string-max-length': 'error',
    'standard-error-responses': 'error',
    'response-status-order': 'error',
    'error-response-order': 'error',
  },
})
