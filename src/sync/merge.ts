import { isTombstone, type SyncKind } from './sync-keys'

export interface RemoteRecord {
  payload: Record<string, unknown>
  updatedAt: number
}

/** put = 用远端 payload 写本地；delete = 删本地行；skip = 本地更权威，什么都不做 */
export type MergeOutcome = { op: 'put' } | { op: 'delete' } | { op: 'skip' }

/**
 * badge / monster / card 的"首次达成（获得）时刻"字段——合并取更早者。
 * ⚠️ 这一条是本文件存在的理由：两台设备各自解开同一枚勋章（或开出同一张卡）时，
 * LWW 会留下**较晚**的时刻，而勋章墙、图鉴、卡册都按"首次"呈现，取晚的就是错的。
 */
const EARLIEST_FIELD: Partial<Record<SyncKind, string>> = {
  badge: 'unlockedAt',
  monster: 'capturedAt',
  card: 'obtainedAt',
  companion_item: 'obtainedAt',
  quest: 'claimedAt',
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * 按 kind 分派合并策略（spec §6 的规则表）。纯函数：只给结论，不碰 Dexie。
 * `local` 为 null 表示本地查不到这条（按自然键或 uuid 索引都没有）。
 */
export function mergeRecord(
  kind: SyncKind,
  local: Record<string, unknown> | null,
  remote: RemoteRecord,
): MergeOutcome {
  const localAt = local === null ? null : (num(local.updatedAt) ?? 0)

  // 墓碑：删除同样服从 LWW——否则 A 删除、B 随后修改，同步一轮会把 B 的修改抹掉
  if (isTombstone(remote.payload)) {
    if (localAt === null) return { op: 'delete' } // 本地本就没有：幂等空删
    return localAt > remote.updatedAt ? { op: 'skip' } : { op: 'delete' }
  }

  if (local === null || localAt === null) return { op: 'put' }

  const field = EARLIEST_FIELD[kind]
  if (field !== undefined) {
    // 取最早：远端缺该字段时退回 updatedAt，本地缺则视为无穷晚（远端一定更早）
    const remoteT = num(remote.payload[field]) ?? remote.updatedAt
    const localT = num(local[field]) ?? Number.POSITIVE_INFINITY
    return remoteT < localT ? { op: 'put' } : { op: 'skip' }
  }

  // 周 Boss：已击败胜过未击败；均已击败取最早 defeatedAt；均未击败走 LWW
  if (kind === 'boss') {
    const remoteDef = num(remote.payload.defeatedAt)
    const localDef = num(local.defeatedAt)
    if (remoteDef !== null && localDef === null) return { op: 'put' }
    if (localDef !== null && remoteDef === null) return { op: 'skip' }
    if (remoteDef !== null && localDef !== null) {
      return remoteDef < localDef ? { op: 'put' } : { op: 'skip' }
    }
    return remote.updatedAt > localAt ? { op: 'put' } : { op: 'skip' }
  }

  // 搭档养成：xp 只增不减（取较大值），相等时比较最早 crownedAt，最后回落 LWW
  if (kind === 'companion') {
    const remoteXp = num(remote.payload.xp) ?? 0
    const localXp = num(local.xp) ?? 0
    if (remoteXp > localXp) return { op: 'put' }
    if (remoteXp < localXp) return { op: 'skip' }
    const remoteCrowned = num(remote.payload.crownedAt)
    const localCrowned = num(local.crownedAt)
    if (remoteCrowned !== null && (localCrowned === null || remoteCrowned < localCrowned)) return { op: 'put' }
    if (localCrowned !== null && (remoteCrowned === null || localCrowned < remoteCrowned)) return { op: 'skip' }
    return remote.updatedAt > localAt ? { op: 'put' } : { op: 'skip' }
  }

  // session / checkin / reward / redemption / exam / wish：LWW。相等保留本地（确定且省写盘）
  return remote.updatedAt > localAt ? { op: 'put' } : { op: 'skip' }
}
