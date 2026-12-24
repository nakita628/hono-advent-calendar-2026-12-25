import * as DeviceDomain from '@/api/domain'
import * as RefreshTokenService from '@/api/services'
import * as UserAgentService from '@/api/services'

type ReadDevicesInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
  /** この端末の ID（auth ミドルウェアが検証済み） */
  readonly deviceId: string
}

/**
 * ログイン中の端末の一覧を、最後に使った順に返す。ログイン 1 回を 1 台と数える。
 *
 * @returns 端末の配列（`id` / `name` / `createdAt` / `lastUsedAt` / `current`）
 * @throws DatabaseError を投げる
 */
export async function readDevices(input: ReadDevicesInput) {
  const families = await RefreshTokenService.readRefreshTokenFamilies({
    userId: input.userId,
    now: new Date(),
  })
  return families.map((family) => {
    const { browser, os } = UserAgentService.readUserAgent({ userAgent: family.userAgent })
    return {
      id: family.familyId,
      name: DeviceDomain.makeDeviceName({ browser, os }),
      createdAt: family.createdAt,
      lastUsedAt: family.lastUsedAt,
      current: family.familyId === input.deviceId,
    }
  })
}

type DeleteDeviceInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
  /** ログアウトさせる端末の ID */
  readonly deviceId: string
}

/**
 * 選んだ端末をログアウトさせる。ほかの人の端末や、もう無い端末の ID では、何も起きない。
 *
 * アクセストークンはどこにも保存していないので、その端末は期限（最長 5 分）まで使える。その後は
 * トークンを更新できず、ログインし直しになる。
 *
 * @throws DatabaseError を投げる
 */
export async function deleteDevice(input: DeleteDeviceInput) {
  await RefreshTokenService.deleteRefreshTokenFamily({
    userId: input.userId,
    familyId: input.deviceId,
  })
}

type DeleteOtherDevicesInput = {
  /** ログイン中のユーザーの ID（auth ミドルウェアが検証済み） */
  readonly userId: string
  /** この端末の ID（auth ミドルウェアが検証済み）。この端末だけは残す */
  readonly deviceId: string
}

/**
 * この端末を除く、すべての端末をログアウトさせる。ほかの端末は、`deleteDevice` と同じように、最長
 * 5 分は使える。
 *
 * @throws DatabaseError を投げる
 */
export async function deleteOtherDevices(input: DeleteOtherDevicesInput) {
  await RefreshTokenService.deleteOtherRefreshTokenFamilies({
    userId: input.userId,
    familyId: input.deviceId,
  })
}
