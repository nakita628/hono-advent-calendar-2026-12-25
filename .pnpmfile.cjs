// typedoc は TypeScript のコンパイラ API（JS 版）を使うので、TypeScript 7（ネイティブ版）では動かない。
// このリポジトリの本体は TypeScript 7 のままにして、typedoc だけが自分用の TypeScript 6 を持つようにする。
// typedoc が TypeScript 7 に対応したら、このファイルごと消す。
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === 'typedoc') {
        delete pkg.peerDependencies?.typescript
        pkg.dependencies = { ...pkg.dependencies, typescript: '6.0.x' }
      }
      return pkg
    },
  },
}
