import { describe, it, expect } from 'vitest'
import { BADGES, BADGES_S2, ALL_BADGES } from './badge-defs'
import { deriveStats } from './stats-derive'
import { evaluate } from './evaluate'
import { MAX_XP } from '../companion/companion-math'

describe('BADGES_S2 定义与去重', () => {
  it('第一季保持 30 枚不动，第二季 24 枚，合并共 54 枚且 id 全部唯一', () => {
    expect(BADGES).toHaveLength(30)
    expect(BADGES_S2).toHaveLength(24)
    expect(ALL_BADGES).toHaveLength(54)
    expect(new Set(ALL_BADGES.map((b) => b.id)).size).toBe(54)
    expect(BADGES_S2.every((b) => b.season === 2 && b.threshold > 0)).toBe(true)
  })

  it('第二季 24 枚勋章均有有效且互不重叠的 AI 宫格坐标 (sheet 3/4)', () => {
    const slots = new Set<string>()
    for (const b of BADGES_S2) {
      expect(b.sprite).toBeDefined()
      const s = b.sprite!
      expect([3, 4]).toContain(s.sheet)
      expect(s.row).toBeGreaterThanOrEqual(0)
      expect(s.row).toBeLessThanOrEqual(3)
      expect(s.col).toBeGreaterThanOrEqual(0)
      expect(s.col).toBeLessThanOrEqual(3)
      slots.add(`${s.sheet}-${s.row}-${s.col}`)
    }
    expect(slots.size).toBe(24)
  })
})

describe('第二季新指标派生与解锁', () => {
  it('正确派生周 Boss 击败/连胜、满级搭档（同一基础怪去重）与周宝箱数', () => {
    const stats = deriveStats([], [], {
      bossWeeks: [
        { weekKey: '2026-W50', bossMonsterId: 'm1', hpTarget: 200, defeatedAt: 1, createdAt: 1 },
        { weekKey: '2026-W51', bossMonsterId: 'm2', hpTarget: 200, defeatedAt: 2, createdAt: 2 },
        { weekKey: '2026-W52', bossMonsterId: 'm3', hpTarget: 200, defeatedAt: 3, createdAt: 3 },
        { weekKey: '2026-W53', bossMonsterId: 'm4', hpTarget: 200, defeatedAt: 4, createdAt: 4 },
      ],
      companions: [
        // 同一只怪的普通和闪光都满级，按 baseId 只算 1 只
        { monsterId: 'space-ufo', xp: MAX_XP, crownedAt: 10, updatedAt: 10 },
        { monsterId: 'space-ufo~shiny', xp: MAX_XP, crownedAt: 20, updatedAt: 20 },
      ],
      questClaims: [
        { id: 'd-1', kind: 'daily', periodKey: '2026-W52', stars: 1, bonusPoints: 0, bonusXp: 10, claimedAt: 1 },
        { id: 'w-2026-W52', kind: 'chest', periodKey: '2026-W52', stars: 0, bonusPoints: 500, bonusXp: 50, claimedAt: 2 },
      ],
    })
    expect(stats.bossDefeats).toBe(4)
    expect(stats.bossStreak).toBe(4)
    expect(stats.crownedCompanions).toBe(1)
    expect(stats.questChests).toBe(1)

    const unlocked = evaluate(stats)
    expect(unlocked).toEqual(expect.arrayContaining(['boss-1', 'boss-4', 'boss-streak-4', 'crown-1', 'chest-1']))
    expect(unlocked).not.toContain('boss-12')
  })
})
