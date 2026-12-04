import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { db } from '../data/db'
import { DEFAULT_WISH_COST, writeWishCost } from './wish-gacha'
import { addWish, deactivateWish, listWishes, seedDefaultWishes, spinWishGacha } from './wish-service'

vi.mock('../data/api', () => ({
  pushWishes: vi.fn(),
  pushRedemptions: vi.fn(),
}))

function installMemoryStorage(): void {
  const mem = new Map<string, string>()
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => mem.clear(),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size },
  }
}

beforeEach(async () => {
  installMemoryStorage()
  await Promise.all([
    db.wishes.clear(), db.checkins.clear(), db.redemptions.clear(), db.questClaims.clear(), db.outbox.clear(),
  ])
})
afterEach(() => { delete (globalThis as unknown as Record<string, unknown>).localStorage })

describe('wish-service', () => {
  it('添加、列出与软删愿望', async () => {
    const a = await addWish('看电影', 'common', 100)
    const b = await addWish('买新绘本', 'rare', 200)
    expect((await listWishes()).map((x) => x.title)).toEqual(['看电影', '买新绘本'])
    await deactivateWish(a.id!)
    expect((await listWishes()).map((x) => x.id)).toEqual([b.id])
  })

  it('seedDefaultWishes 为每条赋予严格递增的 createdAt 避免同步 uuid 撞车', async () => {
    const seeded = await seedDefaultWishes([
      { title: 'A', tier: 'common' },
      { title: 'B', tier: 'rare' },
    ], 1000)
    expect(seeded.map((x) => x.createdAt)).toEqual([1000, 1001])
  })

  it('seedDefaultWishes 重复与并发调用不去重写入重复激活愿望', async () => {
    const presets = [
      { title: 'A', tier: 'common' as const },
      { title: 'B', tier: 'rare' as const },
    ]
    const [first, second] = await Promise.all([
      seedDefaultWishes(presets, 1000),
      seedDefaultWishes(presets, 2000),
    ])
    expect(first.length + second.length).toBe(2)
    expect((await listWishes()).map((x) => x.title)).toEqual(['A', 'B'])

    const third = await seedDefaultWishes([...presets, { title: 'C', tier: 'common' as const }], 3000)
    expect(third.map((x) => x.title)).toEqual(['C'])
    expect((await listWishes()).map((x) => x.title)).toEqual(['A', 'B', 'C'])
  })

  it('奖池为空时返回 empty，不扣分', async () => {
    await db.checkins.put({ date: '2026-12-01', streak: 1, dailyPoints: 5000, totalPoints: 5000 })
    expect(await spinWishGacha(1000, 0.2)).toEqual({ ok: false, reason: 'empty' })
    expect(await db.redemptions.count()).toBe(0)
  })

  it('积分不足时返回 no-points，且计入 questClaims 奖励分', async () => {
    await addWish('挑一杯奶茶', 'common', 10)
    await db.checkins.put({ date: '2026-12-01', streak: 1, dailyPoints: 2100, totalPoints: 2100 })
    expect(await spinWishGacha(1000, 0.2)).toEqual({ ok: false, reason: 'no-points' })

    // 加上周宝箱 500 分后刚好 2600 >= 2500
    await db.questClaims.put({
      id: 'w-2026-W49', kind: 'chest', periodKey: '2026-W49', stars: 0, bonusPoints: 500, bonusXp: 50, claimedAt: 50,
    })
    const res = await spinWishGacha(1000, 0.2)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.redemption.kind).toBe('wish')
      expect(res.redemption.status).toBe('pending')
      expect(res.redemption.cost).toBe(DEFAULT_WISH_COST)
      expect(res.redemption.title).toContain('挑一杯奶茶')
    }
  })

  it('支持自定义单抽价', async () => {
    writeWishCost(1000)
    await addWish('周末去公园', 'rare', 10)
    await db.checkins.put({ date: '2026-12-01', streak: 1, dailyPoints: 1200, totalPoints: 1200 })
    const res = await spinWishGacha(2000, 0.5)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.redemption.cost).toBe(1000)
  })
})
