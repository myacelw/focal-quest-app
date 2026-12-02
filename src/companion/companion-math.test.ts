import { describe, it, expect } from 'vitest'
import { levelFromXp, xpProgress, isCrownedXp, MAX_LEVEL, MAX_XP } from './companion-math'
import { COMPANION_ITEMS } from './companion-defs'

describe('companion-math', () => {
  it('等级曲线从 Lv.1 升至 Lv.10 皇冠满级', () => {
    expect(levelFromXp(0)).toBe(1)
    expect(levelFromXp(39)).toBe(1)
    expect(levelFromXp(40)).toBe(2)
    expect(levelFromXp(300)).toBe(6)
    expect(levelFromXp(MAX_XP)).toBe(MAX_LEVEL)
    expect(levelFromXp(MAX_XP + 500)).toBe(MAX_LEVEL)
    expect(isCrownedXp(599)).toBe(false)
    expect(isCrownedXp(MAX_XP)).toBe(true)
  })

  it('xpProgress 计算当前级内进度百分比', () => {
    const p1 = xpProgress(20)
    expect(p1.level).toBe(1)
    expect(p1.pct).toBe(50)
    expect(p1.crowned).toBe(false)

    const pMax = xpProgress(MAX_XP)
    expect(pMax.level).toBe(10)
    expect(pMax.pct).toBe(100)
    expect(pMax.crowned).toBe(true)
  })
})

describe('COMPANION_ITEMS', () => {
  it('全部物品 id 唯一且不含冒号（同步 uuid 反解依赖）', () => {
    const ids = COMPANION_ITEMS.map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).not.toContain(':')
  })
})
