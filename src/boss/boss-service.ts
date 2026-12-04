import { db, type BossWeekRow, type SessionRow } from '../data/db'
import { pushBoss } from '../data/api'
import { addDays } from '../data/date-utils'
import { getMonsterDef, MONSTER_DEFS, type MonsterDef } from '../dex/monster-defs'
import {
  weekKeyOf, mondayOfWeek, pickWeeklyBoss, computeBossHpTarget, computeWeekDamage,
  type WeekDamageReport,
} from './boss-engine'

export interface BossSnapshot {
  row: BossWeekRow
  monster: MonsterDef
  specialTitleKey?: string
  damage: WeekDamageReport
  justDefeated: boolean
}

/** 确保本周 Boss 记录存在；若在云同步拉取历史前缓存了默认血量，同步后未击败的本周 Boss 自动重算修正 */
export async function ensureCurrentBoss(
  todayStr: string,
  now = Date.now(),
  preloadedSessions?: SessionRow[],
): Promise<BossWeekRow> {
  const weekKey = weekKeyOf(todayStr)
  const existing = await db.bossWeeks.get(weekKey)
  const sessions = preloadedSessions ?? await db.sessions.toArray()
  const mon = mondayOfWeek(todayStr)
  const start = addDays(mon, -14)
  const hasPriorSamples = sessions.some((s) => s.correct > 0 && s.date >= start && s.date < mon)
  const hpTarget = computeBossHpTarget(sessions, mon)
  if (existing) {
    if (existing.defeatedAt === undefined && hasPriorSamples && existing.hpTarget !== hpTarget) {
      const updated: BossWeekRow = { ...existing, hpTarget }
      await db.bossWeeks.put(updated)
      pushBoss([updated])
      return updated
    }
    return existing
  }

  const picked = pickWeeklyBoss(weekKey)
  const row: BossWeekRow = {
    weekKey,
    bossMonsterId: picked.monsterId,
    hpTarget,
    createdAt: now,
  }
  await db.bossWeeks.put(row)
  pushBoss([row])
  return row
}

/** 获取本周 Boss 实时快照；若刚好满足击破条件且未落库 defeatedAt，自动写入并推云 */
export async function getBossSnapshot(todayStr: string, now = Date.now()): Promise<BossSnapshot> {
  const sessions = await db.sessions.toArray()
  let row = await ensureCurrentBoss(todayStr, now, sessions)
  const damage = computeWeekDamage(sessions, row.weekKey, row.hpTarget, todayStr)
  let justDefeated = false

  if (damage.defeated && row.defeatedAt === undefined) {
    row = { ...row, defeatedAt: now }
    await db.bossWeeks.put(row)
    pushBoss([row])
    justDefeated = true
  }

  const picked = pickWeeklyBoss(row.weekKey)
  const monster = getMonsterDef(row.bossMonsterId) ?? MONSTER_DEFS[0]
  return {
    row,
    monster,
    specialTitleKey: picked.specialTitleKey,
    damage,
    justDefeated,
  }
}

export async function listBossDefeats(): Promise<BossWeekRow[]> {
  const all = await db.bossWeeks.toArray()
  return all.filter((r) => r.defeatedAt !== undefined).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1))
}
