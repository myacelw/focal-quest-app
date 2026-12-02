import { db, type QuestClaimRow } from '../data/db'
import { pushQuestClaims } from '../data/api'
import { weekKeyOf } from '../boss/boss-engine'
import { SKINS, isSkinUnlocked } from '../skins/registry'
import { grantCompanionXp, resolveActiveCompanionId } from '../companion/companion-service'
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

export async function claimDailyQuest(
  dateStr: string,
  index: number,
  now = Date.now(),
): Promise<{ claimed: boolean; crowned: boolean }> {
  const id = `d-${dateStr}-${index}`
  const existing = await db.questClaims.get(id)
  if (existing) return { claimed: false, crowned: false }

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
  pushQuestClaims([row])

  let crowned = false
  const compId = await resolveActiveCompanionId()
  if (compId) {
    const xpRes = await grantCompanionXp(compId, QUEST_XP, now)
    if (xpRes?.justCrowned) {
      crowned = true
      await syncBadges(now)
    }
  }
  return { claimed: true, crowned }
}

export async function claimWeeklyChest(
  weekKey: string,
  now = Date.now(),
): Promise<{ claimed: boolean; crowned: boolean }> {
  const chestId = `w-${weekKey}`
  const existing = await db.questClaims.get(chestId)
  if (existing) return { claimed: false, crowned: false }

  const allClaims = await db.questClaims.toArray()
  const stars = allClaims
    .filter((c) => c.kind === 'daily' && c.periodKey === weekKey)
    .reduce((sum, c) => sum + c.stars, 0)
  if (stars < WEEKLY_CHEST_STARS) return { claimed: false, crowned: false }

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
  pushQuestClaims([row])

  let crowned = false
  const compId = await resolveActiveCompanionId()
  if (compId) {
    const xpRes = await grantCompanionXp(compId, CHEST_BONUS_XP, now)
    if (xpRes?.justCrowned) crowned = true
  }
  await syncBadges(now)
  return { claimed: true, crowned }
}
