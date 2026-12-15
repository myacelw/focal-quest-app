import { db, type RewardRow, type RedemptionRow, type CheckinRow } from '../data/db'
import { availablePoints, overspend, sumQuestBonusPoints, monthRepairCount, canRepair, findRepairTarget, REPAIR_COST, REPAIR_MONTHLY_MAX, type RepairEligibility } from './ledger'
import { toDateStr, addDays, monthOf } from '../data/date-utils'
import { pushRewards, pushRedemptions, pushCheckin } from '../data/api'
import { dayFellShort } from '../training/goal'

/** 最新累计积分（来自 checkins 链的最后一条） */
async function latestTotalPoints(): Promise<number> {
  const last = await db.checkins.orderBy('date').last()
  return last ? last.totalPoints : 0
}

/**
 * 缺口日是不是「练了但没练够」。是则不可补签——见 spec §5.6。
 *
 * ⚠️ 刻意**不是** `sessions.count() > 0`：saveSession 只在计时走满时落库，
 * 所以"有行"等价于"完整走完过一节"，用它当判据会把"练到 40 个（门槛 30）却没点
 * 完成键就被收走 iPad"那天永久堵死（那是最该补的一天），同时放过"点开就退出"
 * 的日子（一行都不落）。所以要**重算那天的门槛**，用那天各节真实的 elapsedSec。
 */
async function fellShortOn(dateStr: string): Promise<boolean> {
  const rows = await db.sessions.where('date').equals(dateStr).toArray()
  return dayFellShort(
    rows.reduce((sum, r) => sum + r.correct, 0),
    rows.map((r) => r.elapsedSec),
  )
}

/** 上架奖励（active），家长与孩子都看这一份 */
export async function listRewards(): Promise<RewardRow[]> {
  const all = await db.rewards.toArray()
  return all.filter((r) => r.active).sort((a, b) => a.cost - b.cost)
}

export async function addReward(title: string, cost: number): Promise<void> {
  const row: RewardRow = { title, cost, active: true, createdAt: Date.now() }
  const id = await db.rewards.add(row)
  pushRewards([{ ...row, id }])
}

/** 软删：置 active=false，历史兑换名称快照不受影响 */
export async function deactivateReward(id: number): Promise<void> {
  await db.rewards.update(id, { active: false })
  const row = await db.rewards.get(id)
  if (row) pushRewards([row])
}

/** 周宝箱等额外奖励分 */
export async function getTotalBonusPoints(): Promise<number> {
  return sumQuestBonusPoints(await db.questClaims.toArray())
}

/** 可用积分 = 累计 + 额外奖励 − 未取消消耗 */
export async function getAvailablePoints(): Promise<number> {
  const [total, reds, claims] = await Promise.all([
    latestTotalPoints(), db.redemptions.toArray(), db.questClaims.toArray(),
  ])
  return availablePoints(total, reds, sumQuestBonusPoints(claims))
}

/** 超支分数（含周宝箱额外奖励分） */
export async function getOverspend(): Promise<number> {
  const [total, reds, claims] = await Promise.all([
    latestTotalPoints(), db.redemptions.toArray(), db.questClaims.toArray(),
  ])
  return overspend(total, reds, sumQuestBonusPoints(claims))
}

export async function listRedemptions(): Promise<RedemptionRow[]> {
  const all = await db.redemptions.toArray()
  return all.sort((a, b) => b.createdAt - a.createdAt)
}

export async function listPending(): Promise<RedemptionRow[]> {
  return (await listRedemptions()).filter((r) => r.status === 'pending')
}

const pendingListeners = new Set<() => void>()

export function onPendingChange(fn: () => void): () => void {
  pendingListeners.add(fn)
  return () => { pendingListeners.delete(fn) }
}

export function notifyPendingChange(): void {
  pendingListeners.forEach((fn) => fn())
}

/** 孩子申请兑换：预扣（记 pending）。余额不足或奖励失效返回 null */
export async function requestRedemption(rewardId: number): Promise<RedemptionRow | null> {
  const reward = await db.rewards.get(rewardId)
  if (!reward || !reward.active) return null
  const available = await getAvailablePoints()
  if (available < reward.cost) return null
  const now = Date.now()
  const row: RedemptionRow = {
    kind: 'reward', title: reward.title, cost: reward.cost,
    createdAt: now, createdDate: toDateStr(new Date(now)), status: 'pending',
  }
  const id = await db.redemptions.add(row)
  const saved = { ...row, id }
  pushRedemptions([saved])
  notifyPendingChange()
  return saved
}

/** 家长确认已兑现 */
export async function fulfillRedemption(id: number): Promise<void> {
  await db.redemptions.update(id, { status: 'fulfilled', fulfilledAt: Date.now() })
  const row = await db.redemptions.get(id)
  if (row) pushRedemptions([row])
  notifyPendingChange()
}

/** 家长取消：退回可用积分 */
export async function cancelRedemption(id: number): Promise<void> {
  await db.redemptions.update(id, { status: 'cancelled' })
  const row = await db.redemptions.get(id)
  if (row) pushRedemptions([row])
  notifyPendingChange()
}

export interface RepairStatus extends RepairEligibility {
  streak: number       // 补签后可保住/达到的连续天数
  cost: number
  monthlyMax: number   // 每月上限，供文案显示——UI 从这里拿，不直接 import 常量
  missedDate: string   // 漏掉的那天（= 昨天）
}

/** 首页补签横幅所需状态。缺口检测基于整条 checkins 链，故当天打卡前后都能正确判定。 */
export async function getRepairStatus(today: string): Promise<RepairStatus> {
  const [checkins, available, reds] = await Promise.all([
    db.checkins.toArray(),
    getAvailablePoints(),
    db.redemptions.toArray(),
  ])
  const target = findRepairTarget(checkins, today)
  const targetAttempted = target ? await fellShortOn(target.missedDate) : false
  const elig = canRepair({
    target,
    targetAttempted,
    monthRepairCount: monthRepairCount(reds, monthOf(today)),
    available,
    cost: REPAIR_COST,
  })
  return {
    ...elig,
    // 补签后可见的连续天数：今天已打卡→修正值，否则→补插行 streak
    streak: target ? (target.fixTodayStreak ?? target.phantomStreak) : 0,
    cost: REPAIR_COST,
    monthlyMax: REPAIR_MONTHLY_MAX,
    missedDate: target ? target.missedDate : addDays(today, -1),
  }
}

/**
 * 执行补签：记消耗（fulfilled）+ 补插漏掉那天的打卡行；若今天已打卡且被重置，
 * 顺带把今天行的 streak 接续上去（防止"先打卡后补签"丢连续）。返回是否成功。
 */
export async function doRepair(today: string): Promise<boolean> {
  const [checkins, available, reds] = await Promise.all([
    db.checkins.toArray(),
    getAvailablePoints(),
    db.redemptions.toArray(),
  ])
  const target = findRepairTarget(checkins, today)
  const targetAttempted = target ? await fellShortOn(target.missedDate) : false
  const elig = canRepair({ target, targetAttempted, monthRepairCount: monthRepairCount(reds, monthOf(today)), available, cost: REPAIR_COST })
  if (!elig.ok || !target) return false

  const now = Date.now()
  const redemption: RedemptionRow = {
    kind: 'repair', title: 'repair', cost: REPAIR_COST,
    createdAt: now, createdDate: toDateStr(new Date(now)),
    status: 'fulfilled', fulfilledAt: now, repairDate: target.missedDate,
  }
  const phantom: CheckinRow = {
    date: target.missedDate, streak: target.phantomStreak, dailyPoints: 0, totalPoints: target.phantomTotal,
  }
  // 路径 B：今天已打卡被重置，把今天行接续（只改 streak，保留已赚 dailyPoints/totalPoints）。
  // 事务外先算好，事务里只写、事务后统一 push。
  let fixedToday: CheckinRow | undefined
  const fixStreak = target.fixTodayStreak
  if (fixStreak !== undefined) {
    const todayRow = checkins.find((c) => c.date === today)
    if (todayRow) fixedToday = { ...todayRow, streak: fixStreak }
  }

  // 一个事务包住"记消耗 + 补插打卡"。不包事务时中间失败会扣了分却没补上签——
  // 补签价 500 之后这是真事故，而且账本对不上没法自动修（家长只能手动取消那条消耗）。
  let id = 0
  await db.transaction('rw', db.redemptions, db.checkins, async () => {
    id = await db.redemptions.add(redemption)
    await db.checkins.put(phantom)
    if (fixedToday !== undefined) await db.checkins.put(fixedToday)
  })

  pushRedemptions([{ ...redemption, id }])
  pushCheckin(phantom)
  if (fixedToday !== undefined) pushCheckin(fixedToday)
  return true
}
