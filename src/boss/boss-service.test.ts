import { describe, it, expect, beforeEach, vi } from 'vitest'
import { db } from '../data/db'
import { ensureCurrentBoss, getBossSnapshot, listBossDefeats } from './boss-service'

vi.mock('../data/api', () => ({
  pushBoss: vi.fn(),
}))

beforeEach(async () => {
  await Promise.all([db.bossWeeks.clear(), db.sessions.clear()])
})

describe('boss-service', () => {
  it('首次读取自动生成本周 Boss 并复用同一条记录', async () => {
    const a = await ensureCurrentBoss('2026-12-23', 1000)
    const b = await ensureCurrentBoss('2026-12-25', 2000)
    expect(a.weekKey).toBe(b.weekKey)
    expect(b.createdAt).toBe(1000)
  })

  it('连续 3 个训练日达标后自动写入 defeatedAt 且仅首次返回 justDefeated=true', async () => {
    await db.bossWeeks.put({ weekKey: '2026-W52', bossMonsterId: 'space-black_hole', hpTarget: 200, createdAt: 100 })
    // 2026-W52 是 2026-12-21..27，dailyCap = 70
    await db.sessions.bulkAdd([
      { date: '2026-12-21', startedAtMs: 1, eye: 'left', answered: 80, correct: 80, flips: 80, elapsedSec: 180, acuity: 0.7 },
      { date: '2026-12-22', startedAtMs: 2, eye: 'left', answered: 80, correct: 80, flips: 80, elapsedSec: 180, acuity: 0.7 },
      { date: '2026-12-23', startedAtMs: 3, eye: 'left', answered: 80, correct: 80, flips: 80, elapsedSec: 180, acuity: 0.7 },
    ])
    const s1 = await getBossSnapshot('2026-12-23', 5000)
    expect(s1.damage.defeated).toBe(true)
    expect(s1.justDefeated).toBe(true)
    expect(s1.row.defeatedAt).toBe(5000)

    const s2 = await getBossSnapshot('2026-12-24', 6000)
    expect(s2.justDefeated).toBe(false)
    expect(s2.row.defeatedAt).toBe(5000)

    const defeats = await listBossDefeats()
    expect(defeats).toHaveLength(1)
  })
})
