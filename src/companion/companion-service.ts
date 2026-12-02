import { db, type CompanionItemRow, type CompanionRow, type RedemptionRow } from '../data/db'
import { pushCompanionItems, pushCompanions, pushRedemptions } from '../data/api'
import { toDateStr } from '../data/date-utils'
import { lsGet, lsSet } from '../data/storage'
import { baseIdOf, getMonsterDef, isShinyId, MONSTER_DEFS, type MonsterDef } from '../dex/monster-defs'
import { availablePoints, sumQuestBonusPoints } from '../rewards/ledger'
import {
  COMPANION_ITEMS, DEFAULT_EQUIP, getCompanionItem, type CompanionEquip,
} from './companion-defs'
import {
  isCrownedXp, levelFromXp, SNACK_COST, XP_ON_SNACK, xpProgress, type XpProgress,
} from './companion-math'

export const COMPANION_ACTIVE_KEY = 'fzp.companionActive'
export const COMPANION_EQUIP_KEY = 'fzp.companionEquip'

export function readEquip(): CompanionEquip {
  const raw = lsGet(COMPANION_EQUIP_KEY)
  if (!raw) return { ...DEFAULT_EQUIP }
  try {
    const parsed = JSON.parse(raw) as Partial<CompanionEquip>
    return {
      hat: typeof parsed.hat === 'string' ? parsed.hat : undefined,
      aura: typeof parsed.aura === 'string' ? parsed.aura : undefined,
      room: typeof parsed.room === 'string' && getCompanionItem(parsed.room)?.slot === 'room'
        ? parsed.room
        : DEFAULT_EQUIP.room,
    }
  } catch {
    return { ...DEFAULT_EQUIP }
  }
}

export function writeEquip(eq: CompanionEquip): void {
  lsSet(COMPANION_EQUIP_KEY, JSON.stringify(eq))
}

export function setActiveCompanionId(monsterId: string): void {
  lsSet(COMPANION_ACTIVE_KEY, monsterId)
}

/** 解析当前激活搭档 id：优先取已选且已捕获的怪，否则回落最近捕获的怪 */
export async function resolveActiveCompanionId(): Promise<string | null> {
  const monsters = await db.monsters.toArray()
  if (monsters.length === 0) return null
  const saved = lsGet(COMPANION_ACTIVE_KEY)
  if (saved && monsters.some((m) => m.id === saved)) return saved
  const latest = [...monsters].sort((a, b) => b.capturedAt - a.capturedAt)[0]
  return latest.id
}

export interface ActiveCompanionState {
  monsterId: string
  def: MonsterDef
  shiny: boolean
  row: CompanionRow
  progress: XpProgress
  equip: CompanionEquip
  ownedItems: Set<string>
  fedToday: boolean
}

export async function getActiveCompanion(todayStr: string): Promise<ActiveCompanionState | null> {
  const [monsters, companions, items, reds] = await Promise.all([
    db.monsters.toArray(),
    db.companions.toArray(),
    db.companionItems.toArray(),
    db.redemptions.toArray(),
  ])
  if (monsters.length === 0) return null

  const saved = lsGet(COMPANION_ACTIVE_KEY)
  const monsterId = saved && monsters.some((m) => m.id === saved)
    ? saved
    : [...monsters].sort((a, b) => b.capturedAt - a.capturedAt)[0].id

  const def = getMonsterDef(baseIdOf(monsterId)) ?? MONSTER_DEFS[0]
  const shiny = isShinyId(monsterId)
  const row = companions.find((c) => c.monsterId === monsterId) ?? { monsterId, xp: 0, updatedAt: 0 }

  const ownedItems = new Set<string>(items.map((i) => i.id))
  for (const it of COMPANION_ITEMS) if (it.freeDefault) ownedItems.add(it.id)

  const rawEquip = readEquip()
  const equip: CompanionEquip = {
    hat: rawEquip.hat && ownedItems.has(rawEquip.hat) ? rawEquip.hat : undefined,
    aura: rawEquip.aura && ownedItems.has(rawEquip.aura) ? rawEquip.aura : undefined,
    room: ownedItems.has(rawEquip.room) ? rawEquip.room : DEFAULT_EQUIP.room,
  }
  const fedToday = reds.some(
    (r) => r.kind === 'snack' && r.status !== 'cancelled' && r.createdDate === todayStr,
  )

  return {
    monsterId,
    def,
    shiny,
    row,
    progress: xpProgress(row.xp),
    equip,
    ownedItems,
    fedToday,
  }
}

export interface GrantXpResult {
  monsterId: string
  prevLevel: number
  newLevel: number
  justLeveledUp: boolean
  justCrowned: boolean
  row: CompanionRow
}

export async function grantCompanionXp(
  monsterId: string,
  delta: number,
  now = Date.now(),
): Promise<GrantXpResult | null> {
  if (!monsterId || delta <= 0) return null

  const res = await db.transaction('rw', db.companions, async (): Promise<GrantXpResult> => {
    const prev = await db.companions.get(monsterId)
    const prevXp = prev?.xp ?? 0
    const prevLevel = levelFromXp(prevXp)
    const nextXp = prevXp + delta
    const newLevel = levelFromXp(nextXp)
    const crownedAt = prev?.crownedAt ?? (isCrownedXp(nextXp) ? now : undefined)
    const row: CompanionRow = {
      ...prev,
      monsterId,
      xp: nextXp,
      ...(crownedAt !== undefined ? { crownedAt } : {}),
      updatedAt: now,
    }
    await db.companions.put(row)
    return {
      monsterId,
      prevLevel,
      newLevel,
      justLeveledUp: newLevel > prevLevel,
      justCrowned: prev?.crownedAt === undefined && crownedAt !== undefined,
      row,
    }
  })

  pushCompanions([res.row])
  return res
}

export type FeedSnackResult =
  | { ok: true; xp: GrantXpResult }
  | { ok: false; reason: 'already-fed' | 'no-points' }

/** 每日零食：每天限喂 1 次（护眼/防一天刷满级），500 分 → +20 XP */
export async function feedDailySnack(
  monsterId: string,
  todayStr: string,
  now = Date.now(),
): Promise<FeedSnackResult> {
  type TxRes =
    | { ok: true; xp: GrantXpResult; redemption: RedemptionRow }
    | { ok: false; reason: 'already-fed' | 'no-points' }

  const res = await db.transaction(
    'rw',
    [db.checkins, db.redemptions, db.questClaims, db.companions],
    async (): Promise<TxRes> => {
      const [lastCk, reds, claims, prev] = await Promise.all([
        db.checkins.orderBy('date').last(),
        db.redemptions.toArray(),
        db.questClaims.toArray(),
        db.companions.get(monsterId),
      ])
      const fedToday = reds.some(
        (r) => r.kind === 'snack' && r.status !== 'cancelled' && r.createdDate === todayStr,
      )
      if (fedToday) return { ok: false, reason: 'already-fed' }
      const avail = availablePoints(lastCk ? lastCk.totalPoints : 0, reds, sumQuestBonusPoints(claims))
      if (avail < SNACK_COST) return { ok: false, reason: 'no-points' }

      const redemption: RedemptionRow = {
        kind: 'snack',
        title: 'snack',
        cost: SNACK_COST,
        createdAt: now,
        createdDate: todayStr,
        status: 'fulfilled',
        fulfilledAt: now,
      }
      const rid = await db.redemptions.add(redemption)

      const prevXp = prev?.xp ?? 0
      const prevLevel = levelFromXp(prevXp)
      const nextXp = prevXp + XP_ON_SNACK
      const newLevel = levelFromXp(nextXp)
      const crownedAt = prev?.crownedAt ?? (isCrownedXp(nextXp) ? now : undefined)
      const row: CompanionRow = {
        ...prev,
        monsterId,
        xp: nextXp,
        ...(crownedAt !== undefined ? { crownedAt } : {}),
        updatedAt: now,
      }
      await db.companions.put(row)

      return {
        ok: true,
        redemption: { ...redemption, id: rid },
        xp: {
          monsterId,
          prevLevel,
          newLevel,
          justLeveledUp: newLevel > prevLevel,
          justCrowned: prev?.crownedAt === undefined && crownedAt !== undefined,
          row,
        },
      }
    },
  )

  if (!res.ok) return res
  pushRedemptions([res.redemption])
  pushCompanions([res.xp.row])
  return { ok: true, xp: res.xp }
}

export type BuyItemResult =
  | { ok: true; item: CompanionItemRow }
  | { ok: false; reason: 'invalid' | 'owned' | 'no-points' }

/** 购买装扮或小屋主题：事务内原子扣分+入库，恒为 fulfilled */
export async function buyCompanionItem(itemId: string, now = Date.now()): Promise<BuyItemResult> {
  const def = getCompanionItem(itemId)
  if (!def || def.freeDefault || def.giftOnly) return { ok: false, reason: 'invalid' }

  type TxRes =
    | { ok: true; item: CompanionItemRow; redemption: RedemptionRow }
    | { ok: false; reason: 'invalid' | 'owned' | 'no-points' }

  const res = await db.transaction(
    'rw',
    [db.checkins, db.redemptions, db.questClaims, db.companionItems],
    async (): Promise<TxRes> => {
      const [existing, lastCk, reds, claims] = await Promise.all([
        db.companionItems.get(itemId),
        db.checkins.orderBy('date').last(),
        db.redemptions.toArray(),
        db.questClaims.toArray(),
      ])
      if (existing) return { ok: false, reason: 'owned' }
      const avail = availablePoints(lastCk ? lastCk.totalPoints : 0, reds, sumQuestBonusPoints(claims))
      if (avail < def.cost) return { ok: false, reason: 'no-points' }

      const redemption: RedemptionRow = {
        kind: 'shop',
        title: itemId,
        cost: def.cost,
        createdAt: now,
        createdDate: toDateStr(new Date(now)),
        status: 'fulfilled',
        fulfilledAt: now,
      }
      const rid = await db.redemptions.add(redemption)
      const item: CompanionItemRow = { id: itemId, obtainedAt: now }
      await db.companionItems.put(item)
      return { ok: true, item, redemption: { ...redemption, id: rid } }
    },
  )

  if (!res.ok) return res
  pushRedemptions([res.redemption])
  pushCompanionItems([res.item])
  return { ok: true, item: res.item }
}

/** 幂等赠送免费限定道具（如圣诞欢迎礼🎅圣诞帽） */
export async function grantGiftItem(itemId: string, now = Date.now()): Promise<boolean> {
  const def = getCompanionItem(itemId)
  if (!def) return false
  const existing = await db.companionItems.get(itemId)
  if (existing) return false
  const row: CompanionItemRow = { id: itemId, obtainedAt: now }
  await db.companionItems.put(row)
  pushCompanionItems([row])
  return true
}

/** 全部已达成 Lv.10 皇冠的怪兽基础 id 集合（普通或闪光任一满级即点亮图鉴 👑） */
export async function listCrownedBaseIds(): Promise<Set<string>> {
  const rows = await db.companions.toArray()
  return new Set(
    rows
      .filter((r) => r.crownedAt !== undefined || isCrownedXp(r.xp))
      .map((r) => baseIdOf(r.monsterId)),
  )
}
