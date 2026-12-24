import { DateTime, Effect } from 'effect'
import * as z from 'zod'

import * as DeviceDomain from '@/api/domain'
import * as RefreshTokenService from '@/api/services'
import * as UserAgentService from '@/api/services'

const ReadDevicesInput = z
  .object({
    userId: z.string().brand<'UserId'>().meta({
      description: 'ログイン中のユーザーの ID（auth ミドルウェアが検証済み）',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
    deviceId: z.string().brand<'DeviceId'>().meta({
      description: 'この端末の ID（auth ミドルウェアが検証済み）',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'ログイン中の端末の一覧を読むための入力' })

/**
 * ログイン中の端末の一覧を、最後に使った順に返す。ログイン 1 回を 1 台と数える。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as readDevices
 *   participant R as RefreshTokenService（D1）
 *   participant A as UserAgentService
 *   participant D as DeviceDomain
 *   U->>R: readRefreshTokenFamilies
 *   R-->>U: 続いているログイン（familyId, userAgent, createdAt, lastUsedAt）
 *   loop ログインごと
 *     U->>A: readUserAgent
 *     A-->>U: browser, os（分からないものは undefined）
 *     U->>D: makeDeviceName
 *     D-->>U: name
 *   end
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID（auth ミドルウェアが検証済み）
 * @param input.deviceId - この端末の ID（auth ミドルウェアが検証済み）
 * @returns 端末の配列（`id`・`name`・`createdAt`・`lastUsedAt`・`current`）。失敗すると
 * DatabaseError
 */
export const readDevices = Effect.fn('readDevices')(function* (
  input: z.infer<typeof ReadDevicesInput>,
) {
  const now = yield* DateTime.nowAsDate
  const families = yield* RefreshTokenService.readRefreshTokenFamilies({
    userId: input.userId,
    now,
  })
  return yield* Effect.all(
    families.map(
      Effect.fnUntraced(function* (family) {
        const { browser, os } = yield* UserAgentService.readUserAgent({
          userAgent: family.userAgent,
        })
        return {
          id: family.familyId,
          name: DeviceDomain.makeDeviceName({ browser, os }),
          createdAt: family.createdAt,
          lastUsedAt: family.lastUsedAt,
          current: family.familyId === input.deviceId,
        } as const
      }),
    ),
  )
})

const DeleteDeviceInput = z
  .object({
    userId: z.string().brand<'UserId'>().meta({
      description: 'ログイン中のユーザーの ID（auth ミドルウェアが検証済み）',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
    deviceId: z
      .string()
      .brand<'DeviceId'>()
      .meta({ description: 'ログアウトさせる端末の ID', example: 'rf9a2b3c4d5e6f7g8h9i0j1k' }),
  })
  .readonly()
  .meta({ description: '端末をログアウトさせるための入力' })

/**
 * 選んだ端末をログアウトさせる。ほかの人の端末や、もう無い端末の ID では、何も起きない。
 *
 * アクセストークンはどこにも保存していないので、その端末は期限（最長 5 分）まで使える。その後は
 * トークンを更新できず、ログインし直しになる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteDevice
 *   participant R as RefreshTokenService（D1）
 *   U->>R: deleteRefreshTokenFamily
 *   R-->>U: 完了
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID（auth ミドルウェアが検証済み）
 * @param input.deviceId - ログアウトさせる端末の ID
 * @returns なし。失敗すると DatabaseError
 */
export const deleteDevice = Effect.fn('deleteDevice')(function* (
  input: z.infer<typeof DeleteDeviceInput>,
) {
  yield* RefreshTokenService.deleteRefreshTokenFamily({
    userId: input.userId,
    familyId: input.deviceId,
  })
})

const DeleteOtherDevicesInput = z
  .object({
    userId: z.string().brand<'UserId'>().meta({
      description: 'ログイン中のユーザーの ID（auth ミドルウェアが検証済み）',
      example: 'tz4a98xxat96iws9zmbrgj3a',
    }),
    deviceId: z.string().brand<'DeviceId'>().meta({
      description: 'この端末の ID（auth ミドルウェアが検証済み）。この端末だけは残す',
      example: 'rf9a2b3c4d5e6f7g8h9i0j1k',
    }),
  })
  .readonly()
  .meta({ description: 'ほかの端末をすべてログアウトさせるための入力' })

/**
 * この端末を除く、すべての端末をログアウトさせる。ほかの端末は、`deleteDevice` と同じように、最長
 * 5 分は使える。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as deleteOtherDevices
 *   participant R as RefreshTokenService（D1）
 *   U->>R: deleteOtherRefreshTokenFamilies
 *   R-->>U: 完了
 * ```
 *
 * @param input.userId - ログイン中のユーザーの ID（auth ミドルウェアが検証済み）
 * @param input.deviceId - この端末の ID（auth ミドルウェアが検証済み）。この端末だけは残す
 * @returns なし。失敗すると DatabaseError
 */
export const deleteOtherDevices = Effect.fn('deleteOtherDevices')(function* (
  input: z.infer<typeof DeleteOtherDevicesInput>,
) {
  yield* RefreshTokenService.deleteOtherRefreshTokenFamilies({
    userId: input.userId,
    familyId: input.deviceId,
  })
})
