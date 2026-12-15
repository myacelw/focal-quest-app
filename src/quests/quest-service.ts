import { db, type CompanionRow, type QuestClaimRow } from '../data/db'
import { pushCompanions, pushQuestClaims } from '../data/api'
import { weekKeyOf } from '../boss/boss-engine'
import { SKINS, isSkinUnlocked } from '../skins/registry'
import { resolveActiveCompanionId } from '../companion/companion-service'
import { isCrownedXp } from '../companion/companion-math'
import { syncBadges } from '../badges/badge-service'
import {
  CHEST_BONUS_POINTS, CHEST_BONUS_XP, QUEST_XP, WEEKLY_CHEST_STARS,
  evaluateDailyQuests, pickDailyQuests, readDaySignals, type DailyQuestDef,
} from './quest-engine'

export interface QuestItemState {
  def: DailyQuestDef
  done: boolean
  claimed: boolean
}

export interface QuestBoardState {
  todayStr: string
  weekKey: string
  items: QuestItemState[]
  weekStars: number
  chestClaimed: boolean
}

export async function getQuestBoardState(todayStr: string): Promise<QuestBoardState> {
  const weekKey = weekKeyOf(todayStr)
  const [todaySessions, todayCheckin, lastCheckin, allClaims] = await Promise.all([
    db.sessions.where('date').equals(todayStr).toArray(),
    db.checkins.get(todayStr),
    db.checkins.orderBy('date').last(),
    db.questClaims.toArray(),
  ])

  const totalPoints = lastCheckin?.totalPoints ?? 0
  const unlockedGameSkins = SKINS
    .filter((s) => s.id !== 'plain' && isSkinUnlocked(s.id, totalPoints))
    .map((s) => s.id)

  const quests = pickDailyQuests(todayStr, unlockedGameSkins)
  const signals = readDaySignals(todayStr)
  const doneFlags = evaluateDailyQuests(quests, todaySessions, todayCheckin !== undefined, signals)

  const claimSet = new Set(allClaims.map((c) => c.id))
  const items: QuestItemState[] = quests.map((def, i) => ({
    def,
    done: doneFlags[i],
    claimed: claimSet.has(`d-${todayStr}-${def.index}`),
  }))

  const weekStars = allClaims
    .filter((c) => c.kind === 'daily' && c.periodKey === weekKey)
    .reduce((sum, c) => sum + c.stars, 0)
  const chestClaimed = claimSet.has(`w-${weekKey}`)

  return { todayStr, weekKey, items, weekStars, chestClaimed }
}

async function addCompanionXpInTx(
  monsterId: string,
  delta: number,
  now: number,
): Promise<{ row: CompanionRow; justCrowned: boolean } | null> {
  if (!monsterId || delta <= 0) return null
  const prev = await db.companions.get(monsterId)
  const prevXp = prev?.xp ?? 0
  const nextXp = prevXp + delta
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
    row,
    justCrowned: prev?.crownedAt === undefined && crownedAt !== undefined,
  }
}

export async function claimDailyQuest(
  dateStr: string,
  index: number,
  now = Date.now(),
): Promise<{ claimed: boolean; crowned: boolean }> {
  const id = `d-${dateStr}-${index}`
  const compId = await resolveActiveCompanionId()
  const signals = readDaySignals(dateStr)

  const res = await db.transaction(
    'rw',
    [db.sessions, db.checkins, db.questClaims, db.companions],
    async (): Promise<
      | { claimed: false }
      | { claimed: true; row: QuestClaimRow; compRow?: CompanionRow; justCrowned: boolean }
    > => {
      const existing = await db.questClaims.get(id)
      if (existing) return { claimed: false }

      const [todaySessions, todayCheckin, lastCheckin] = await Promise.all([
        db.sessions.where('date').equals(dateStr).toArray(),
        db.checkins.get(dateStr),
        db.checkins.orderBy('date').last(),
      ])
      const totalPoints = lastCheckin?.totalPoints ?? 0
      const unlockedGameSkins = SKINS
        .filter((s) => s.id !== 'plain' && isSkinUnlocked(s.id, totalPoints))
        .map((s) => s.id)
      const quests = pickDailyQuests(dateStr, unlockedGameSkins)
      const doneFlags = evaluateDailyQuests(quests, todaySessions, todayCheckin !== undefined, signals)
      const pos = quests.findIndex((q) => q.index === index)
      if (pos === -1 || !doneFlags[pos]) return { claimed: false }

      const row: QuestClaimRow = {
        id,
        kind: 'daily',
        periodKey: weekKeyOf(dateStr),
        stars: 1,
        bonusPoints: 0,
        bonusXp: QUEST_XP,
        claimedAt: now,
      }
      await db.questClaims.put(row)

      const xpRes = await addCompanionXpInTx(compId, QUEST_XP, now)
      return {
        claimed: true,
        row,
        compRow: xpRes?.row,
        justCrowned: xpRes?.justCrowned ?? false,
      }
    },
  )

  if (!res.claimed) return { claimed: false, crowned: false }
  pushQuestClaims([res.row])
  if (res.compRow) pushCompanions([res.compRow])
  if (res.justCrowned) await syncBadges(now)
  return { claimed: true, crowned: res.justCrowned }
}

export async function claimWeeklyChest(
  weekKey: string,
  now = Date.now(),
): Promise<{ claimed: boolean; crowned: boolean }> {
  const chestId = `w-${weekKey}`
  const compId = await resolveActiveCompanionId()

  const res = await db.transaction(
    'rw',
    [db.questClaims, db.companions],
    async (): Promise<
      | { claimed: false }
      | { claimed: true; row: QuestClaimRow; compRow?: CompanionRow; justCrowned: boolean }
    > => {
      const existing = await db.questClaims.get(chestId)
      if (existing) return { claimed: false }

      const allClaims = await db.questClaims.toArray()
      const stars = allClaims
        .filter((c) => c.kind === 'daily' && c.periodKey === weekKey)
        .reduce((sum, c) => sum + c.stars, 0)
      if (stars < WEEKLY_CHEST_STARS) return { claimed: false }

      const row: QuestClaimRow = {
        id: chestId,
        kind: 'chest',
        periodKey: weekKey,
        stars: 0,
        bonusPoints: CHEST_BONUS_POINTS,
        bonusXp: CHEST_BONUS_XP,
        claimedAt: now,
      }
      await db.questClaims.put(row)

      const xpRes = await addCompanionXpInTx(compId, CHEST_BONUS_XP, now)
      return {
        claimed: true,
        row,
        compRow: xpRes?.row,
        justCrowned: xpRes?.justCrowned ?? false,
      }
    },
  )

  if (!res.claimed) return { claimed: false, crowned: false }
  pushQuestClaims([res.row])
  if (res.compRow) pushCompanions([res.compRow])
  await syncBadges(now)
  return { claimed: true, crowned: res.justCrowned }
}
