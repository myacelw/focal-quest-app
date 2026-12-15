import { db, type WishRow, type RedemptionRow } from '../data/db'
import { availablePoints, sumQuestBonusPoints } from './ledger'
import { pickWish, readWishCost, type WishTier } from './wish-gacha'
import { toDateStr } from '../data/date-utils'
import { pushWishes, pushRedemptions } from '../data/api'
import { notifyPendingChange } from './rewards-service'

export async function listWishes(): Promise<WishRow[]> {
  const all = await db.wishes.toArray()
  return all.filter((w) => w.active).sort((a, b) => a.createdAt - b.createdAt)
}

export async function addWish(title: string, tier: WishTier, now = Date.now()): Promise<WishRow> {
  const row: WishRow = { title, tier, active: true, createdAt: now }
  const id = await db.wishes.add(row)
  const saved = { ...row, id }
  pushWishes([saved])
  return saved
}

export async function deactivateWish(id: number): Promise<void> {
  await db.wishes.update(id, { active: false })
  const row = await db.wishes.get(id)
  if (row) pushWishes([row])
}

export async function seedDefaultWishes(
  presets: readonly { title: string; tier: WishTier }[],
  now = Date.now(),
): Promise<WishRow[]> {
  const saved = await db.transaction('rw', db.wishes, async () => {
    const existing = await db.wishes.toArray()
    const seen = new Set(existing.filter((w) => w.active).map((w) => w.title))
    const inserted: WishRow[] = []
    for (let i = 0; i < presets.length; i++) {
      if (seen.has(presets[i].title)) continue
      seen.add(presets[i].title)
      // 错开 1ms 保证每条自增记录的 createdAt 自然键唯一，不撞同步 uuid
      const row: WishRow = {
        title: presets[i].title,
        tier: presets[i].tier,
        active: true,
        createdAt: now + inserted.length,
      }
      const id = await db.wishes.add(row)
      inserted.push({ ...row, id })
    }
    return inserted
  })
  if (saved.length > 0) pushWishes(saved)
  return saved
}

export type SpinWishResult =
  | { ok: true; wish: WishRow; redemption: RedemptionRow }
  | { ok: false; reason: 'empty' | 'no-points' }

/**
 * 抽一次愿望扭蛋：在单一事务内校验奖池 + 余额并写入待兑现记录（kind: 'wish', status: 'pending'）。
 * 孩子端绝不渲染撤销按钮，防抽到普通奖反悔重刷。
 */
export async function spinWishGacha(now = Date.now(), rand = Math.random()): Promise<SpinWishResult> {
  const cost = readWishCost()

  const result: SpinWishResult = await db.transaction(
    'rw',
    [db.checkins, db.redemptions, db.questClaims, db.wishes],
    async (): Promise<SpinWishResult> => {
      const [wishes, lastCk, reds, claims] = await Promise.all([
        db.wishes.toArray(),
        db.checkins.orderBy('date').last(),
        db.redemptions.toArray(),
        db.questClaims.toArray(),
      ])
      const active = wishes.filter((w) => w.active)
      if (active.length === 0) return { ok: false, reason: 'empty' }
      const avail = availablePoints(lastCk ? lastCk.totalPoints : 0, reds, sumQuestBonusPoints(claims))
      if (avail < cost) return { ok: false, reason: 'no-points' }
      const picked = pickWish(active, rand)
      if (!picked) return { ok: false, reason: 'empty' }
      const redemption: RedemptionRow = {
        kind: 'wish',
        title: `🎁 ${picked.title}`,
        cost,
        createdAt: now,
        createdDate: toDateStr(new Date(now)),
        status: 'pending',
      }
      const id = await db.redemptions.add(redemption)
      return { ok: true, wish: picked, redemption: { ...redemption, id } }
    },
  )

  if (result.ok) {
    pushRedemptions([result.redemption])
    notifyPendingChange()
  }
  return result
}
