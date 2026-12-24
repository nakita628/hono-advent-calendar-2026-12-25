import { defineConfig } from 'vite-plus'

// `pnpm check`（vp check）のフォーマットと lint の設定。アプリと同じ決まりにする。
const ignorePatterns = ['.output/**', 'test-results/**', 'playwright-report/**']

export default defineConfig({
  fmt: {
    printWidth: 100,
    singleQuote: true,
    semi: false,
    sortPackageJson: true,
    sortImports: {},
    ignorePatterns,
  },
  lint: {
    ignorePatterns,
    jsPlugins: ['./lint.js'],
    options: { typeAware: true, typeCheck: true },
    overrides: [{ files: ['tests/**'], rules: { 'custom/test-in-describe': 'error' } }],
  },
})
