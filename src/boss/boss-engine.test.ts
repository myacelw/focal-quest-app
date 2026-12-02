import { describe, it, expect } from 'vitest'
import {
  mondayOfWeek, weekKeyOf, datesInWeek, prevWeekKey,
  pickWeeklyBoss, computeBossHpTarget, dailyDamageCap, computeWeekDamage, computeBossStats,
  HP_DEFAULT, HP_MIN, HP_MAX,
} from './boss-engine'
import type { BossWeekRow, SessionRow } from '../data/db'

function ses(date: string, correct: number): SessionRow {
  return { date, startedAtMs: 1, eye: 'left', answered: correct, correct, flips: correct, elapsedSec: 180, acuity: 0.7 }
}

describe('ISO 周工具', () => {
  it('同一周周一到周日映射到同一个 weekKey', () => {
    // 2026-12-21 是周一，2026-12-27 是周日
    const wk = weekKeyOf('2026-12-25')
    expect(mondayOfWeek('2026-12-25')).toBe('2026-12-21')
    expect(mondayOfWeek('2026-12-27')).toBe('2026-12-21')
    const days = datesInWeek(wk)
    expect(days).toHaveLength(7)
    expect(days[0]).toBe('2026-12-21')
    expect(days[6]).toBe('2026-12-27')
    for (const d of days) expect(weekKeyOf(d)).toBe(wk)
  })

  it('prevWeekKey 跨越新年边界仍连续', () => {
    const wk1 = weekKeyOf('2027-01-04')
    const wkPrev = prevWeekKey(wk1)
    expect(datesInWeek(wkPrev)[6]).toBe('2027-01-03')
  })
})

describe('pickWeeklyBoss', () => {
  it('同一周确定性返回同一只史诗 Boss；圣诞周带特别称号', () => {
    const xmas = weekKeyOf('2026-12-25')
    const a = pickWeeklyBoss(xmas)
    const b = pickWeeklyBoss(xmas)
    expect(a).toEqual(b)
    expect(a.specialTitleKey).toBe('boss.special.christmas')
    expect(pickWeeklyBoss('2026-W20').specialTitleKey).toBeUndefined()
  })
})

describe('computeBossHpTarget', () => {
  it('无历史样本回落默认 250', () => {
    expect(computeBossHpTarget([], '2026-12-21')).toBe(HP_DEFAULT)
  })

  it('按近 14 天中位数 × 4.5 向上取整到 10 并钳制', () => {
    // 前 14 天：3 天分别 40, 60, 80 → 中位数 60 × 4.5 = 270
    const rows = [ses('2026-12-07', 40), ses('2026-12-10', 60), ses('2026-12-12', 80), ses('2026-12-22', 999)]
    expect(computeBossHpTarget(rows, '2026-12-21')).toBe(270)
    expect(computeBossHpTarget([ses('2026-12-10', 5)], '2026-12-21')).toBe(HP_MIN)
    expect(computeBossHpTarget([ses('2026-12-10', 999)], '2026-12-21')).toBe(HP_MAX)
  })
})

describe('computeWeekDamage — 单日 35% 护眼伤害上限', () => {
  it('单日无论多肝最多打掉 35% 血量，至少需 3 天才能击破', () => {
    const wk = weekKeyOf('2026-12-21')
    const hp = 200
    expect(dailyDamageCap(hp)).toBe(70)

    // 周一一口气答对 500 题，仍只造成 70 伤害
    const r1 = computeWeekDamage([ses('2026-12-21', 500)], wk, hp, '2026-12-21')
    expect(r1.totalDamage).toBe(70)
    expect(r1.remainHp).toBe(130)
    expect(r1.defeated).toBe(false)
    expect(r1.hitDailyCap).toBe(true)

    // 周一+周二各 100 题 → 140 伤害，仍未击破
    const r2 = computeWeekDamage([ses('2026-12-21', 100), ses('2026-12-22', 100)], wk, hp, '2026-12-22')
    expect(r2.totalDamage).toBe(140)
    expect(r2.defeated).toBe(false)

    // 第 3 天周三打满 70 → 210 钳制到 200，成功击破！
    const r3 = computeWeekDamage(
      [ses('2026-12-21', 100), ses('2026-12-22', 100), ses('2026-12-23', 100)],
      wk, hp, '2026-12-23',
    )
    expect(r3.totalDamage).toBe(200)
    expect(r3.remainHp).toBe(0)
    expect(r3.defeated).toBe(true)
    expect(r3.hitDailyCap).toBe(false)
  })
})

describe('computeBossStats', () => {
  it('准确统计总击败数与最长连续击败周数', () => {
    const rows: BossWeekRow[] = [
      { weekKey: '2026-W40', bossMonsterId: 'm1', hpTarget: 200, defeatedAt: 1, createdAt: 1 },
      { weekKey: '2026-W41', bossMonsterId: 'm2', hpTarget: 200, defeatedAt: 2, createdAt: 2 },
      { weekKey: '2026-W42', bossMonsterId: 'm3', hpTarget: 200, createdAt: 3 }, // 未击败，断链
      { weekKey: '2026-W43', bossMonsterId: 'm4', hpTarget: 200, defeatedAt: 4, createdAt: 4 },
      { weekKey: '2026-W44', bossMonsterId: 'm5', hpTarget: 200, defeatedAt: 5, createdAt: 5 },
      { weekKey: '2026-W45', bossMonsterId: 'm6', hpTarget: 200, defeatedAt: 6, createdAt: 6 },
    ]
    expect(computeBossStats(rows)).toEqual({ totalDefeats: 5, maxBossStreak: 3 })
  })
})
