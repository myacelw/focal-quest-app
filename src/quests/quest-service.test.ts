import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { db } from '../data/db'
import { CHEST_BONUS_POINTS, CHEST_BONUS_XP, QUEST_XP, WEEKLY_CHEST_STARS } from './quest-engine'
import { claimDailyQuest, claimWeeklyChest, getQuestBoardState } from './quest-service'
import { weekKeyOf } from '../boss/boss-engine'
import { DEFAULT_PET_ID } from '../companion/companion-defs'

vi.mock('../data/api', () => ({
  pushQuestClaims: vi.fn(),
  pushCompanions: vi.fn(),
  pushBadges: vi.fn(),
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
    db.sessions.clear(), db.checkins.clear(), db.questClaims.clear(),
    db.monsters.clear(), db.companions.clear(), db.badges.clear(), db.bossWeeks.clear(),
  ])
})
afterEach(() => { delete (globalThis as unknown as Record<string, unknown>).localStorage })

describe('quest-service', () => {
  it('领取每日任务幂等加星并给当前搭档加 10 XP', async () => {
    await db.checkins.put({ date: '2026-12-25', streak: 1, dailyPoints: 30, totalPoints: 30 })

    const r1 = await claimDailyQuest('2026-12-25', 0, 1000)
    expect(r1.claimed).toBe(true)
    // 幂等防重复刷
    const r2 = await claimDailyQuest('2026-12-25', 0, 1001)
    expect(r2.claimed).toBe(false)

    expect((await db.companions.get(DEFAULT_PET_ID))?.xp).toBe(QUEST_XP)
    const board = await getQuestBoardState('2026-12-25')
    expect(board.items[0].done).toBe(true)
    expect(board.items[0].claimed).toBe(true)
    expect(board.weekStars).toBe(1)
  })

  it('本周攒满 10 颗星才可开启周宝箱（+500 分 +50 亲密度）', async () => {
    const wk = weekKeyOf('2026-12-25')
    // 9 颗星不够
    for (let i = 0; i < 9; i++) {
      await db.questClaims.put({
        id: `d-2026-12-2${Math.floor(i / 3) + 1}-${i % 3}`,
        kind: 'daily', periodKey: wk, stars: 1, bonusPoints: 0, bonusXp: QUEST_XP, claimedAt: i + 1,
      })
    }
    expect((await claimWeeklyChest(wk, 2000)).claimed).toBe(false)

    // 凑齐第 10 颗
    await db.questClaims.put({
      id: 'd-2026-12-25-0', kind: 'daily', periodKey: wk, stars: 1, bonusPoints: 0, bonusXp: QUEST_XP, claimedAt: 10,
    })
    const ok = await claimWeeklyChest(wk, 3000)
    expect(ok.claimed).toBe(true)
    expect((await claimWeeklyChest(wk, 3001)).claimed).toBe(false)

    const chest = await db.questClaims.get(`w-${wk}`)
    expect(chest?.bonusPoints).toBe(CHEST_BONUS_POINTS)
    expect((await db.companions.get(DEFAULT_PET_ID))?.xp).toBe(CHEST_BONUS_XP)
    const board = await getQuestBoardState('2026-12-25')
    expect(board.weekStars).toBe(WEEKLY_CHEST_STARS)
    expect(board.chestClaimed).toBe(true)
  })

  it('未完成任务或非法 index 不可领取，并发双击只发一次奖励', async () => {
    // 未打卡：今日第 0 项未完成，不可领
    const uncompleted = await claimDailyQuest('2026-12-25', 0, 1000)
    expect(uncompleted.claimed).toBe(false)
    expect(await db.questClaims.count()).toBe(0)
    expect((await db.companions.get(DEFAULT_PET_ID))?.xp).toBeUndefined()

    // 打卡后，非法 index 依然不可领
    await db.checkins.put({ date: '2026-12-25', streak: 1, dailyPoints: 30, totalPoints: 30 })
    expect((await claimDailyQuest('2026-12-25', 99, 1001)).claimed).toBe(false)
    expect((await claimDailyQuest('2026-12-25', -1, 1002)).claimed).toBe(false)

    // 并发双击同一已完成的任务，只成功一次、XP 只加一次
    const [a, b] = await Promise.all([
      claimDailyQuest('2026-12-25', 0, 1003),
      claimDailyQuest('2026-12-25', 0, 1004),
    ])
    expect([a.claimed, b.claimed].filter(Boolean)).toHaveLength(1)
    expect(await db.questClaims.count()).toBe(1)
    expect((await db.companions.get(DEFAULT_PET_ID))?.xp).toBe(QUEST_XP)
  })
})
