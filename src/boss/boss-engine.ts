import type { BossWeekRow, SessionRow } from '../data/db'
import { addDays, daysBetween } from '../data/date-utils'
import { MONSTER_DEFS } from '../dex/monster-defs'

export const DAILY_CAP_RATIO = 0.35
export const HP_MULTIPLIER = 4.5
export const HP_MIN = 120
export const HP_MAX = 2000
export const HP_DEFAULT = 250

/** 返回 dateStr 所在周的周一（本地 YYYY-MM-DD，周一为一周起点） */
export function mondayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() // 0 = Sun, 1 = Mon .. 6 = Sat
  const offset = day === 0 ? -6 : 1 - day
  return addDays(dateStr, offset)
}

/** ISO 周键（形如 '2026-W52'，不含冒号） */
export function weekKeyOf(dateStr: string): string {
  const monday = mondayOfWeek(dateStr)
  // ISO 8601：该周周四所在的公历年即为周所在年份
  const thursday = addDays(monday, 3)
  const isoYear = thursday.slice(0, 4)
  const week1Monday = mondayOfWeek(`${isoYear}-01-04`)
  const weekNum = Math.round(daysBetween(week1Monday, monday) / 7) + 1
  return `${isoYear}-W${String(weekNum).padStart(2, '0')}`
}

/** 从周键还原周一～周日 7 天 YYYY-MM-DD */
export function datesInWeek(weekKey: string): string[] {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  if (!m) return []
  const isoYear = m[1]
  const weekNum = Number(m[2])
  const week1Monday = mondayOfWeek(`${isoYear}-01-04`)
  const mon = addDays(week1Monday, (weekNum - 1) * 7)
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i))
}

/** 上一周的周键 */
export function prevWeekKey(weekKey: string): string {
  const days = datesInWeek(weekKey)
  if (days.length === 0) return weekKey
  return weekKeyOf(addDays(days[0], -7))
}

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 按 weekKey 从史诗怪兽池确定性轮换挑选 1 只本周 Boss；圣诞当周带特别称号 */
export function pickWeeklyBoss(weekKey: string): { monsterId: string; specialTitleKey?: string } {
  const epics = MONSTER_DEFS.filter((m) => m.rarity === 'epic')
  const pool = epics.length > 0 ? epics : MONSTER_DEFS
  const idx = hashStr(weekKey) % pool.length
  const days = datesInWeek(weekKey)
  const isChristmasWeek = days.some((d) => d.endsWith('-12-25'))
  return {
    monsterId: pool[idx].id,
    ...(isChristmasWeek ? { specialTitleKey: 'boss.special.christmas' } : {}),
  }
}

/**
 * 自适应周 Boss 总血量：
 * 取 weekMondayStr 前 14 天内有有效训练日（答对>0）的每日答对总数中位数 × 4.5，
 * 向上取整到 10 的倍数并钳制在 [120, 2000]；无样本回落 250。
 */
export function computeBossHpTarget(sessions: readonly SessionRow[], weekMondayStr: string): number {
  const start = addDays(weekMondayStr, -14)
  const end = addDays(weekMondayStr, -1)
  const byDay = new Map<string, number>()
  for (const s of sessions) {
    if (s.date >= start && s.date <= end && s.correct > 0) {
      byDay.set(s.date, (byDay.get(s.date) ?? 0) + s.correct)
    }
  }
  if (byDay.size === 0) return HP_DEFAULT
  const vals = [...byDay.values()].sort((a, b) => a - b)
  const mid = vals.length % 2 === 1
    ? vals[(vals.length - 1) / 2]
    : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2
  const raw = Math.ceil((mid * HP_MULTIPLIER) / 10) * 10
  return Math.min(HP_MAX, Math.max(HP_MIN, raw))
}

/** 医学护眼边界：单日最高对 Boss 造成总血量 35% 的伤害（至少分 3 天打完，防一次性肝眼） */
export function dailyDamageCap(hpTarget: number): number {
  return Math.ceil(hpTarget * DAILY_CAP_RATIO)
}

export interface DayDamage {
  date: string
  raw: number
  capped: number
}

export interface WeekDamageReport {
  totalDamage: number
  remainHp: number
  defeated: boolean
  days: DayDamage[]
  todayRaw: number
  todayCapped: number
  dailyCap: number
  hitDailyCap: boolean
}

/** 从本周 sessions 聚合周伤害（每天先钳制到 dailyCap 再求和） */
export function computeWeekDamage(
  sessions: readonly SessionRow[],
  weekKey: string,
  hpTarget: number,
  todayStr: string,
): WeekDamageReport {
  const cap = dailyDamageCap(hpTarget)
  const weekDays = datesInWeek(weekKey)
  const rawByDay = new Map<string, number>()
  for (const s of sessions) {
    if (s.correct > 0) rawByDay.set(s.date, (rawByDay.get(s.date) ?? 0) + s.correct)
  }

  let sum = 0
  const days: DayDamage[] = weekDays.map((date) => {
    const raw = rawByDay.get(date) ?? 0
    const capped = Math.min(raw, cap)
    sum += capped
    return { date, raw, capped }
  })

  const totalDamage = Math.min(hpTarget, sum)
  const remainHp = Math.max(0, hpTarget - totalDamage)
  const defeated = remainHp === 0
  const todayRaw = rawByDay.get(todayStr) ?? 0
  const todayCapped = Math.min(todayRaw, cap)
  const hitDailyCap = todayRaw >= cap && !defeated

  return { totalDamage, remainHp, defeated, days, todayRaw, todayCapped, dailyCap: cap, hitDailyCap }
}

/** 统计总击败数与最长连续击败周数（供战绩墙与勋章第二季消费） */
export function computeBossStats(rows: readonly BossWeekRow[]): { totalDefeats: number; maxBossStreak: number } {
  const defeatedKeys = [...new Set(rows.filter((r) => r.defeatedAt !== undefined).map((r) => r.weekKey))].sort()
  if (defeatedKeys.length === 0) return { totalDefeats: 0, maxBossStreak: 0 }

  let maxStreak = 1
  let curStreak = 1
  for (let i = 1; i < defeatedKeys.length; i++) {
    if (prevWeekKey(defeatedKeys[i]) === defeatedKeys[i - 1]) {
      curStreak += 1
      if (curStreak > maxStreak) maxStreak = curStreak
    } else {
      curStreak = 1
    }
  }
  return { totalDefeats: defeatedKeys.length, maxBossStreak: maxStreak }
}
