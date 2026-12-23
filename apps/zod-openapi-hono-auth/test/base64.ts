/**
 * すべてのテストファイルで、最初に実行される（vitest.config.ts の setupFiles）。
 *
 * Node 24 が `--js-base-64` で有効にする `Uint8Array.prototype.toBase64` / `toHex` は、バッファの
 * 途中から始まるビュー（`subarray` で作ったもの）を渡すと、バッファの先頭から読んでしまう。
 * Workers は正しく読む。jose は JWE のタグをこの形のビューから base64url にするので、
 * そのままでは TOTP の秘密を復号できない。
 *
 * 壊れている Node でだけ、ビューをコピーしてから変換するように直す。
 */
const view = new Uint8Array([0, 1]).subarray(1)

if (view.toHex() !== '01') {
  // どちらも下で `call` に `this` を渡して呼ぶ。
  // oxlint-disable-next-line typescript/unbound-method
  const { toBase64, toHex } = Uint8Array.prototype

  Uint8Array.prototype.toBase64 = function fixedToBase64(options) {
    return toBase64.call(this.slice(), options)
  }

  Uint8Array.prototype.toHex = function fixedToHex() {
    return toHex.call(this.slice())
  }
}
