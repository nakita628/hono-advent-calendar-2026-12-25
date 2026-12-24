import { err, ok, safeTry } from 'neverthrow'
import * as z from 'zod'

import {
  REFRESH_TOKEN_FAMILY_MAX_AGE,
  REFRESH_TOKEN_MAX_AGE,
  REFRESH_TOKEN_REUSE_GRACE,
} from '@/api/constants'
import * as PasswordDomain from '@/api/domain'
import * as RefreshTokenDomain from '@/api/domain'
import {
  invalidCredentials,
  invalidToken,
  refreshTokenReused,
  tooManyLoginAttempts,
} from '@/api/errors'
import * as JwtService from '@/api/services'
import * as PasswordService from '@/api/services'
import * as RateLimitService from '@/api/services'
import * as RefreshTokenService from '@/api/services'
import * as UserService from '@/api/services'

// `yield*` は `Result` の中身を取り出し、エラーならそこで usecase を終えて返す。失敗を見て次の手を
// 決めるところでは、代わりに `ResultAsync` を await し、`Result` を調べる。
//
// 成功が 2 通り以上ある usecase も、選択型で答える。`createSession` が返すのは、`session`
// （ログインのトークンを持つ）か `secondFactor`（2 段階目を待っているログインのトークンを持つ）で、
// どちらかが欠けたオブジェクトにはならない。

const CreateSessionInput = z
  .object({
    email: z.string().brand<'Email'>().meta({
      description: 'メールアドレス（前後の空白を除き、小文字にしたもの）',
      example: 'taro@example.com',
    }),
    password: z.string().brand<'Password'>().meta({
      description: 'ログインで入力された平文のパスワード',
      example: 'correct horse battery staple',
    }),
    userAgent: z.string().optional().meta({
      description: 'ログインに使ったブラウザの User-Agent。送ってこなければ undefined',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: 'メールアドレスとパスワードでログインするための入力' })

/**
 * メールアドレスとパスワードでログインする。2 段階認証を有効にしたユーザーにとって、これは
 * 1 段階目でしかない。まだ誰もログインしていない。
 *
 * 未登録のアドレスと間違ったパスワードは、同じエラーになり、同じ時間がかかる。`verifyPassword` は
 * どちらの場合も呼び、ハッシュが無いときも本物の照合と同じ時間を使う。メッセージからも
 * 応答時間からも、アドレスが登録されているかどうかは分からない。
 *
 * パスワードを確かめる前に、試行をアドレスごとに数える。総当たりを止めるためで、多すぎる試行は、
 * 正しいパスワードでも受け付けない。GitHub や Google でのログインと、パスワードの再設定は止まらない
 * ので、誰かに試行を繰り返されても、持ち主が締め出されたままにはならない。
 *
 * ログインの先は、読んだユーザーと照合の結果から、domain（`readPasswordLoginDecision`）が判断する。
 * `user` を持つのは `logIn` だけで、ログインのトークンはそのユーザーに対して発行する。
 * `askSecondFactor` が持つのは `userId` だけ。それに対して署名するのは 2 段階目のトークンで、
 * 1 段階目を通った証明にはなるが、誰もログインさせない。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as createSession
 *   participant X as RateLimitService
 *   participant S as UserService（D1）
 *   participant P as PasswordService
 *   participant L as PasswordDomain
 *   participant D as RefreshTokenDomain
 *   participant R as RefreshTokenService（D1）
 *   participant J as JwtService
 *   U->>X: countLoginAttempt
 *   opt 試行が多すぎる
 *     X-->>U: false
 *     U-->>U: TooManyLoginAttempts
 *   end
 *   U->>S: readLoginByEmail
 *   S-->>U: user と hashedPassword（未登録のアドレス、退会したユーザー、パスワードのログインが無ければ undefined）
 *   U->>P: verifyPassword
 *   P-->>U: パスワードが一致するかどうか（ハッシュが無ければ false）
 *   U->>L: readPasswordLoginDecision
 *   alt 見つからない、またはパスワードが違う
 *     L-->>U: refuse
 *     U-->>U: InvalidCredentials
 *   else パスワードが正しく、2 段階認証が有効
 *     L-->>U: askSecondFactor（userId を持つ）
 *     U->>J: signSecondFactorToken
 *     J-->>U: secondFactorToken
 *   else パスワードが正しい
 *     L-->>U: logIn（user を持つ）
 *     U->>D: makeRefreshTokenFamilyExpiry
 *     D-->>U: familyExpiresAt, expiresAt
 *     U->>R: createRefreshTokenFamily
 *     R-->>U: familyId, tokenId
 *     U->>J: signAccessToken
 *     U->>J: signRefreshToken
 *     J-->>U: accessToken, refreshToken
 *   end
 * ```
 *
 * @param input.email - メールアドレス（前後の空白を除き、小文字にしたもの）
 * @param input.password - ログインで入力された平文のパスワード
 * @param input.userAgent - ログインに使ったブラウザの User-Agent。送ってこなければ undefined
 * @returns `session`（`user`（`id` / `name` / `email` / `totpEnabled`）、`accessToken`、
 * `refreshToken` を持つ）か、`secondFactor`（2 段階目の種類 `secondFactor` と
 * `secondFactorToken` を持つ）。アドレスまたはパスワードが違えば InvalidCredentials、
 * 試行が多すぎれば TooManyLoginAttempts、それ以外の失敗は DatabaseError
 */
export const createSession = (input: z.infer<typeof CreateSessionInput>) =>
  safeTry(async function* () {
    const allowed = await RateLimitService.countLoginAttempt({ email: input.email })
    if (!allowed) {
      // 数えるのは 1 分ごと（cloudflare.config.ts の LOGIN_RATE_LIMITER）。
      return err(tooManyLoginAttempts({ retryAfter: 60 }))
    }
    const login = yield* UserService.readLoginByEmail({ email: input.email })
    const matches = await PasswordService.verifyPassword({
      password: input.password,
      hashedPassword: login?.hashedPassword,
    })
    const decision = PasswordDomain.readPasswordLoginDecision({ login, matches })
    if (decision.type === 'refuse') {
      return err(invalidCredentials())
    }
    if (decision.type === 'askSecondFactor') {
      const secondFactorToken = await JwtService.signSecondFactorToken({
        userId: decision.userId,
      })
      return ok({ type: 'secondFactor', secondFactor: 'totp', secondFactorToken } as const)
    }
    const { user } = decision
    const now = new Date()
    const expiry = RefreshTokenDomain.makeRefreshTokenFamilyExpiry({
      now,
      maxAge: REFRESH_TOKEN_MAX_AGE,
      familyMaxAge: REFRESH_TOKEN_FAMILY_MAX_AGE,
    })
    const family = yield* RefreshTokenService.createRefreshTokenFamily({
      userId: user.id,
      userAgent: input.userAgent,
      now,
      familyExpiresAt: expiry.familyExpiresAt,
      expiresAt: expiry.expiresAt,
    })
    const accessToken = await JwtService.signAccessToken({
      userId: user.id,
      deviceId: family.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: user.id,
      familyId: family.familyId,
      tokenId: family.tokenId,
      issuedAt: family.createdAt,
      expiresAt: family.expiresAt,
    })
    return ok({ type: 'session', user, accessToken, refreshToken } as const)
  })

const RefreshSessionInput = z
  .object({
    refreshToken: z.string().meta({
      description: 'リフレッシュトークンの Cookie の値',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6InJ0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: 'リフレッシュトークンでログインを続けるための入力' })

/**
 * リフレッシュトークンでログインを続ける。新しいアクセストークンを発行し、リフレッシュトークンを
 * 置き換える（ローテーション）。アクセストークンが無い、または期限切れのときに auth ミドルウェアが
 * 呼ぶので、ブラウザが自分でトークンを更新することはない。
 *
 * リフレッシュトークンは 1 度だけ使える。すでに置き換えられたトークンが提示されたら、コピーされたと
 * いうことなので、ログイン全体を失効させる。盗んだ者もユーザーも、ログインし直すことになる。例外は
 * 直前に置き換えられたトークンだけ。同時に送られたリクエストは同じトークンを持っているので、
 * どれにも後継のトークンを返す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as refreshSession
 *   participant J as JwtService
 *   participant R as RefreshTokenService（D1）
 *   participant D as RefreshTokenDomain
 *   U->>J: verifyRefreshToken
 *   J-->>U: userId, familyId, tokenId（失敗なら InvalidToken）
 *   U->>R: readRefreshTokenFamily
 *   R-->>U: 系列・トークン・その後継の行
 *   U->>D: makeRefreshTokenState
 *   D-->>U: 状態: loginEnded / forgotten / replaced / current
 *   U->>D: readRefreshDecision
 *   alt 再利用（置き換えから時間がたった、または 2 度置き換えられた）
 *     D-->>U: reuse
 *     U->>R: deleteRefreshTokenFamily
 *     U-->>U: RefreshTokenReused（呼び出し側がログに出す）
 *   else ログインがもう無い / 期限切れ
 *     D-->>U: revoked / expired
 *     U-->>U: InvalidToken
 *   else 猶予（直前に置き換えられた）
 *     D-->>U: grace, 後継のトークン
 *   else ローテーション（現在のトークン）
 *     D-->>U: rotate, expiresAt
 *     U->>R: createRotatedRefreshToken
 *     R-->>U: 後継のトークン
 *     Note over U: ForeignKeyConstraintError（その間にログインが終わった）: InvalidToken
 *   end
 *   U->>J: signAccessToken
 *   U->>J: signRefreshToken
 *   J-->>U: accessToken, refreshToken（後継のトークンから署名）
 * ```
 *
 * @param input.refreshToken - リフレッシュトークンの Cookie の値
 * @returns `userId`（`UserId` のブランド付き）、`deviceId`（この端末の ID。`DeviceId` のブランド付き）、
 * `accessToken`、`refreshToken`。トークンでログインを続けられなければ InvalidToken、置き換え済みの
 * トークンがまた提示されたら RefreshTokenReused、それ以外の失敗は DatabaseError
 */
export const refreshSession = (input: z.infer<typeof RefreshSessionInput>) =>
  safeTry(async function* () {
    const claims = yield* JwtService.verifyRefreshToken({ token: input.refreshToken })
    const now = new Date()
    const family = yield* RefreshTokenService.readRefreshTokenFamily(claims)
    // 行を 4 つの状態のどれかに直し、その状態から判断する。
    const state = RefreshTokenDomain.makeRefreshTokenState({ family })
    const decision = RefreshTokenDomain.readRefreshDecision({
      now,
      maxAge: REFRESH_TOKEN_MAX_AGE,
      grace: REFRESH_TOKEN_REUSE_GRACE,
      state,
    })
    if (decision.type === 'reuse') {
      yield* RefreshTokenService.deleteRefreshTokenFamily({
        userId: claims.userId,
        familyId: claims.familyId,
      })
      // 呼び出し側が何が起きたかをログに出せるように、エラーにはユーザーとログインの ID を入れる。
      return err(refreshTokenReused({ userId: claims.userId, familyId: claims.familyId }))
    }
    if (decision.type === 'revoked') {
      return err(invalidToken({ reason: 'invalid' }))
    }
    if (decision.type === 'expired') {
      return err(invalidToken({ reason: 'expired' }))
    }
    if (decision.type === 'grace') {
      // 同時に送られたリクエストは同じトークンを持っている。どれにも後継のトークンを返し、もう一度
      // ローテーションはしない。
      const accessToken = await JwtService.signAccessToken({
        userId: claims.userId,
        deviceId: claims.familyId,
      })
      const refreshToken = await JwtService.signRefreshToken({
        userId: claims.userId,
        familyId: claims.familyId,
        tokenId: decision.next.tokenId,
        issuedAt: decision.next.createdAt,
        expiresAt: decision.next.expiresAt,
      })
      return ok({
        userId: claims.userId,
        deviceId: claims.familyId,
        accessToken,
        refreshToken,
      } as const)
    }
    const rotated = await RefreshTokenService.createRotatedRefreshToken({
      familyId: claims.familyId,
      previousTokenId: claims.tokenId,
      now,
      expiresAt: decision.expiresAt,
    })
    if (rotated.isErr()) {
      // 読み取りと書き込みの間にログインが終わった（ログアウト）。そのトークンはもう有効ではない。
      if (rotated.error.type === 'ForeignKeyConstraintError') {
        return err(invalidToken({ reason: 'invalid' }))
      }
      return err(rotated.error)
    }
    const next = rotated.value
    if (next === undefined) {
      return err(invalidToken({ reason: 'invalid' }))
    }
    const accessToken = await JwtService.signAccessToken({
      userId: claims.userId,
      deviceId: claims.familyId,
    })
    const refreshToken = await JwtService.signRefreshToken({
      userId: claims.userId,
      familyId: claims.familyId,
      tokenId: next.tokenId,
      issuedAt: next.createdAt,
      expiresAt: next.expiresAt,
    })
    return ok({
      userId: claims.userId,
      deviceId: claims.familyId,
      accessToken,
      refreshToken,
    } as const)
  })

const DeleteSessionInput = z
  .object({
    refreshToken: z.string().brand<'RefreshToken'>().optional().meta({
      description: 'リフレッシュトークンの Cookie の値。無ければ undefined',
      example:
        'eyJhbGciOiJFZERTQSIsInR5cCI6InJ0K2p3dCIsImtpZCI6IjEifQ.eyJzdWIiOiJ0ejRhOTh4eGF0OTZpd3M5em1icmdqM2EifQ.c2lnbmF0dXJl',
    }),
  })
  .readonly()
  .meta({ description: 'ログアウトするための入力' })

/**
 * ログアウトする。リフレッシュトークンが属するログインを終わらせるので、コピーした者がいても、その
 * トークンはもう使えない。ほかの端末のログインは残る。
 *
 * ログアウトは必ず成功する。Cookie が無い、またはトークンが検証を通らない（期限切れや偽造）ときは、
 * 終わらせるログインが無い。アクセストークンは見ない。どこにも保存しておらず、5 分以内に自然に
 * 切れる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteSession
 *   participant J as JwtService
 *   participant R as RefreshTokenService（D1）
 *   alt リフレッシュトークンがある
 *     U->>J: verifyRefreshToken
 *     alt 検証を通る
 *       J-->>U: userId, familyId
 *       U->>R: deleteRefreshTokenFamily
 *     else 通らない
 *       J-->>U: InvalidToken（終わらせるものが無い）
 *     end
 *   end
 * ```
 *
 * @param input.refreshToken - リフレッシュトークンの Cookie の値。無ければ undefined
 * @returns なし。失敗すると DatabaseError
 */
export const deleteSession = (input: z.infer<typeof DeleteSessionInput>) =>
  safeTry(async function* () {
    if (input.refreshToken !== undefined) {
      // 検証を通らないトークンはどのログインも指さないので、終わらせるものが無い。
      const claims = await JwtService.verifyRefreshToken({ token: input.refreshToken })
      if (claims.isOk()) {
        yield* RefreshTokenService.deleteRefreshTokenFamily({
          userId: claims.value.userId,
          familyId: claims.value.familyId,
        })
      }
    }
    return ok()
  })
