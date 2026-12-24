// 自作の lint ルール（vite.config.ts の `jsPlugins` で読む）。

// `test` に続くメンバーの名前。`test('…', …)` は null、`test.beforeEach(…)` は 'beforeEach'。
// `test` から始まらない式は undefined。
function testMember(expression) {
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

// ファイルの直下に書かせないもの（テストとフック）。`test.use` のような設定は直下でよい。
const TEST_MEMBERS = new Set([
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

export default {
  meta: { name: 'custom' },
  rules: {
    // 目的: テストとフックを test.describe の中に書かせる。何を守るテストかが、結果の一覧で分かる。
    //   NG: test('24 時間を過ぎたリンクは使えない', …)  // ファイルの直下
    //   OK: test.describe('登録', () => { test('24 時間を過ぎたリンクは使えない', …) })
    'test-in-describe': {
      create(context) {
        return {
          Program(node) {
            for (const statement of node.body) {
              if (statement.type !== 'ExpressionStatement') continue
              const member = testMember(statement.expression)
              if (member === undefined || !TEST_MEMBERS.has(member)) continue
              context.report({
                node: statement,
                message:
                  "テストとフックは `test.describe('<何を守るか>', () => { … })` の中に書いてください。",
              })
            }
          },
        }
      },
    },
  },
}
