import { db, type BossWeekRow } from '../data/db'
import { pushBoss } from '../data/api'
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

/** 确保本周 Boss 记录存在（首日初始化后落库并推云） */
export async function ensureCurrentBoss(todayStr: string, now = Date.now()): Promise<BossWeekRow> {
  const weekKey = weekKeyOf(todayStr)
  const existing = await db.bossWeeks.get(weekKey)
  if (existing) return existing

  const sessions = await db.sessions.toArray()
  const monday = mondayOfWeek(todayStr)
  const hpTarget = computeBossHpTarget(sessions, monday)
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
  let row = await ensureCurrentBoss(todayStr, now)
  const sessions = await db.sessions.toArray()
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
