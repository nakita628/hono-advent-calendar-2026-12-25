/**
 * サーバーの鍵を作り、.env に書く行を出力する。トークンに署名する Ed25519 の鍵と、TOTP の秘密を
 * 暗号化する鍵。
 * 使い方: pnpm keygen >> .env
 */
import { generateEnv } from './keys.ts'

const env = await generateEnv()

process.stdout.write(
  `JWT_PRIVATE_KEY=${env.JWT_PRIVATE_KEY}\nJWT_PUBLIC_KEYS=${env.JWT_PUBLIC_KEYS}\nTOTP_ENCRYPTION_KEY=${env.TOTP_ENCRYPTION_KEY}\n`,
)
