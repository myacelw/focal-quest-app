import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { db } from '../data/db'
import { MAX_XP, SNACK_COST, XP_ON_SNACK } from './companion-math'
import {
  buyCompanionItem, feedDailySnack, getActiveCompanion, grantCompanionXp,
  grantGiftItem, listCrownedBaseIds, readEquip, setActiveCompanionId, writeEquip,
} from './companion-service'

vi.mock('../data/api', () => ({
  pushCompanions: vi.fn(),
  pushCompanionItems: vi.fn(),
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
    db.monsters.clear(), db.companions.clear(), db.companionItems.clear(),
    db.checkins.clear(), db.redemptions.clear(), db.questClaims.clear(),
  ])
})
afterEach(() => { delete (globalThis as unknown as Record<string, unknown>).localStorage })

describe('companion-service', () => {
  it('未选搭档或 localStorage 存有旧怪兽 id 时平滑回落 pet-bunny，切换精选搭档生效', async () => {
    const s0 = await getActiveCompanion('2026-12-25')
    expect(s0.monsterId).toBe('pet-bunny')
    expect(s0.pet.id).toBe('pet-bunny')

    // 模拟旧版浏览器缓存了怪兽 id
    setActiveCompanionId('space-alien')
    const sLegacy = await getActiveCompanion('2026-12-25')
    expect(sLegacy.monsterId).toBe('pet-bunny')

    setActiveCompanionId('pet-kitty')
    const s2 = await getActiveCompanion('2026-12-25')
    expect(s2.monsterId).toBe('pet-kitty')
    expect(s2.pet.id).toBe('pet-kitty')
  })

  it('grantCompanionXp 累加经验并在满级时记录 crownedAt + 汇总基础 id', async () => {
    const r1 = await grantCompanionXp('pet-bunny', MAX_XP - 10, 1000)
    expect(r1?.justCrowned).toBe(false)
    expect((await listCrownedBaseIds()).size).toBe(0)

    const r2 = await grantCompanionXp('pet-bunny', 30, 2000)
    expect(r2?.justCrowned).toBe(true)
    expect(r2?.row.crownedAt).toBe(2000)
    expect((await listCrownedBaseIds()).has('pet-bunny')).toBe(true)
  })

  it('每日零食严格每天限喂 1 次', async () => {
    await db.checkins.put({ date: '2026-12-25', streak: 1, dailyPoints: 5000, totalPoints: 5000 })
    const r1 = await feedDailySnack('pet-bunny', '2026-12-25', 1000)
    expect(r1.ok).toBe(true)
    if (r1.ok) expect(r1.xp.row.xp).toBe(XP_ON_SNACK)

    // 当天第二次被拦
    const r2 = await feedDailySnack('pet-bunny', '2026-12-25', 2000)
    expect(r2).toEqual({ ok: false, reason: 'already-fed' })

    // 隔天可再次喂食
    const r3 = await feedDailySnack('pet-bunny', '2026-12-26', 3000)
    expect(r3.ok).toBe(true)
    expect((await db.redemptions.where('kind').equals('snack').toArray()).every((x) => x.cost === SNACK_COST && x.status === 'fulfilled')).toBe(true)
  })

  it('购买装扮防重复购买、防余额不足，gift 幂等', async () => {
    await db.checkins.put({ date: '2026-12-25', streak: 1, dailyPoints: 1600, totalPoints: 1600 })
    expect(await buyCompanionItem('hat-wizard')).toEqual({ ok: false, reason: 'no-points' })
    const ok = await buyCompanionItem('hat-bow', 1000)
    expect(ok.ok).toBe(true)
    expect(await buyCompanionItem('hat-bow', 1001)).toEqual({ ok: false, reason: 'owned' })

    expect(await grantGiftItem('hat-santa', 500)).toBe(true)
    expect(await grantGiftItem('hat-santa', 600)).toBe(false)
  })

  it('支持 hat/face/body/aura/room 五槽位同时佩戴，且旧版 hat-glasses 自动迁移至 face', async () => {
    writeEquip({
      hat: 'hat-crown',
      face: 'face-heart',
      body: 'body-star',
      aura: 'aura-stardust',
      room: 'room-coral',
    })
    expect(readEquip()).toEqual({
      hat: 'hat-crown',
      face: 'face-heart',
      body: 'body-star',
      aura: 'aura-stardust',
      room: 'room-coral',
    })

    // 模拟旧版 localStorage：hat-glasses 存在 hat 里
    localStorage.setItem('fzp.companionEquip', JSON.stringify({ hat: 'hat-glasses', room: 'room-candy' }))
    expect(readEquip()).toEqual({
      hat: undefined,
      face: 'hat-glasses',
      body: undefined,
      aura: undefined,
      room: 'room-candy',
    })

    // 购买并拉取激活状态：帽子 + 脸饰 + 胸针同时生效
    await db.checkins.put({ date: '2026-12-25', streak: 1, dailyPoints: 10000, totalPoints: 10000 })
    await grantGiftItem('hat-santa', 100)
    await buyCompanionItem('face-round', 200)
    await buyCompanionItem('body-bell', 300)
    writeEquip({ hat: 'hat-santa', face: 'face-round', body: 'body-bell', room: 'room-candy' })
    const active = await getActiveCompanion('2026-12-25')
    expect(active.equip).toEqual({
      hat: 'hat-santa',
      face: 'face-round',
      body: 'body-bell',
      aura: undefined,
      room: 'room-candy',
    })
  })
})
