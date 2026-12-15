import { describe, it, expect } from 'vitest'
import { mergeRecord } from './merge'

const T = 1_700_000_000_000

describe('mergeRecord — 本地没有这条', () => {
  it('一律写入', () => {
    expect(mergeRecord('session', null, { payload: { correct: 9 }, updatedAt: T })).toEqual({ op: 'put' })
  })
})

describe('mergeRecord — LWW（session / checkin / reward / redemption / exam）', () => {
  it('远端更新则覆盖本地', () => {
    const local = { correct: 5, updatedAt: T }
    expect(mergeRecord('session', local, { payload: { correct: 9 }, updatedAt: T + 1000 })).toEqual({ op: 'put' })
  })

  it('远端更旧则保留本地', () => {
    const local = { correct: 9, updatedAt: T }
    expect(mergeRecord('session', local, { payload: { correct: 5 }, updatedAt: T - 1000 })).toEqual({ op: 'skip' })
  })

  it('时间相等则保留本地（结果确定，且省一次写盘）', () => {
    const local = { correct: 9, updatedAt: T }
    expect(mergeRecord('session', local, { payload: { correct: 5 }, updatedAt: T })).toEqual({ op: 'skip' })
  })

  it('reward 软删（active=false）能靠 LWW 传播', () => {
    const local = { title: '看动画片', active: true, updatedAt: T }
    expect(mergeRecord('reward', local, { payload: { title: '看动画片', active: false }, updatedAt: T + 1 }))
      .toEqual({ op: 'put' })
  })

  it('redemption 状态流转（pending→fulfilled）能靠 LWW 传播', () => {
    const local = { status: 'pending', updatedAt: T }
    expect(mergeRecord('redemption', local, { payload: { status: 'fulfilled' }, updatedAt: T + 1 }))
      .toEqual({ op: 'put' })
  })

  it('exam 走 LWW', () => {
    const local = { date: '2026-07-01', left: 0.6, updatedAt: T }
    expect(mergeRecord('exam', local, { payload: { date: '2026-07-01', left: 0.8 }, updatedAt: T + 1 }))
      .toEqual({ op: 'put' })
  })

  it('checkin 走 LWW（链条错乱交给 reconcileCheckins 整体重算，不在这里修）', () => {
    const local = { date: '2026-07-20', streak: 1, updatedAt: T }
    expect(mergeRecord('checkin', local, { payload: { date: '2026-07-20', streak: 3 }, updatedAt: T + 1 }))
      .toEqual({ op: 'put' })
  })
})

describe('mergeRecord — badge / monster / card 取最早', () => {
  it('card 按 obtainedAt 取最早 —— "首次获得时刻"才是正确语义', () => {
    const local = { id: 'pony-7', obtainedAt: T, updatedAt: T }
    // 远端更早：覆盖本地
    expect(mergeRecord('card', local, { payload: { id: 'pony-7', obtainedAt: T - 1 }, updatedAt: T + 5 }))
      .toEqual({ op: 'put' })
    // 远端更晚：即使 updatedAt 更大也保留本地（LWW 会在这里犯错）
    expect(mergeRecord('card', local, { payload: { id: 'pony-7', obtainedAt: T + 1 }, updatedAt: T + 5 }))
      .toEqual({ op: 'skip' })
  })
})

describe('mergeRecord — badge / monster 取最早', () => {
  it('远端 unlockedAt 更早则覆盖（首次达成时刻才是正确语义）', () => {
    const local = { id: 'streak-7', unlockedAt: T, updatedAt: T }
    expect(mergeRecord('badge', local, { payload: { id: 'streak-7', unlockedAt: T - 86_400_000 }, updatedAt: T - 1 }))
      .toEqual({ op: 'put' })
  })

  it('远端 unlockedAt 更晚就保留本地——即使远端 updatedAt 更大（LWW 会在这里犯错）', () => {
    const local = { id: 'streak-7', unlockedAt: T, updatedAt: T }
    expect(mergeRecord('badge', local, { payload: { id: 'streak-7', unlockedAt: T + 86_400_000 }, updatedAt: T + 99_999 }))
      .toEqual({ op: 'skip' })
  })

  it('monster 按 capturedAt 取最早', () => {
    const local = { id: 'sp-ufo', capturedAt: T, updatedAt: T }
    expect(mergeRecord('monster', local, { payload: { id: 'sp-ufo', capturedAt: T - 1 }, updatedAt: T + 5 }))
      .toEqual({ op: 'put' })
    expect(mergeRecord('monster', local, { payload: { id: 'sp-ufo', capturedAt: T + 1 }, updatedAt: T + 5 }))
      .toEqual({ op: 'skip' })
  })

  it('远端 payload 缺时间戳字段时退回 updatedAt 比较（不崩、不误删）', () => {
    const local = { id: 'streak-7', unlockedAt: T, updatedAt: T }
    expect(mergeRecord('badge', local, { payload: { id: 'streak-7' }, updatedAt: T - 1 })).toEqual({ op: 'put' })
  })
})

describe('mergeRecord — 墓碑', () => {
  it('本地更旧则删除本地行', () => {
    const local = { date: '2026-07-01', updatedAt: T }
    expect(mergeRecord('exam', local, { payload: { _deleted: true }, updatedAt: T + 1 })).toEqual({ op: 'delete' })
  })

  it('本地更新则不删（删除也要服从 LWW，否则"删了又改"的顺序会被反转）', () => {
    const local = { date: '2026-07-01', updatedAt: T + 10 }
    expect(mergeRecord('exam', local, { payload: { _deleted: true }, updatedAt: T })).toEqual({ op: 'skip' })
  })

  it('本地本就没有也返回 delete（幂等空删，调用方无需分支）', () => {
    expect(mergeRecord('exam', null, { payload: { _deleted: true }, updatedAt: T })).toEqual({ op: 'delete' })
  })
})

describe('mergeRecord — 第二季新 kind（boss / companion / companion_item / quest / wish）', () => {
  it('boss：已击败胜过未击败；均击败取最早 defeatedAt；均未击败走 LWW', () => {
    const undefeated = { weekKey: '2026-W52', hpTarget: 200, updatedAt: T }
    const defeated = { weekKey: '2026-W52', hpTarget: 200, defeatedAt: T - 10, updatedAt: T - 5 }
    expect(mergeRecord('boss', undefeated, { payload: defeated, updatedAt: T - 5 })).toEqual({ op: 'put' })
    expect(mergeRecord('boss', defeated, { payload: undefeated, updatedAt: T + 999 })).toEqual({ op: 'skip' })
    expect(mergeRecord('boss', defeated, { payload: { ...defeated, defeatedAt: T - 20 }, updatedAt: T + 1 })).toEqual({ op: 'put' })
    expect(mergeRecord('boss', defeated, { payload: { ...defeated, defeatedAt: T }, updatedAt: T + 1 })).toEqual({ op: 'skip' })
    expect(mergeRecord('boss', undefeated, { payload: { ...undefeated, hpTarget: 300 }, updatedAt: T + 1 })).toEqual({ op: 'put' })
  })

  it('companion：xp 取较大值，相等时 crownedAt 取最早', () => {
    const low = { monsterId: 'space-ufo', xp: 30, updatedAt: T }
    const high = { monsterId: 'space-ufo', xp: 60, updatedAt: T - 1 }
    expect(mergeRecord('companion', low, { payload: high, updatedAt: T - 1 })).toEqual({ op: 'put' })
    expect(mergeRecord('companion', high, { payload: low, updatedAt: T + 999 })).toEqual({ op: 'skip' })

    const c1 = { monsterId: 'space-ufo', xp: 600, crownedAt: T, updatedAt: T }
    expect(mergeRecord('companion', c1, { payload: { ...c1, crownedAt: T - 5 }, updatedAt: T + 1 })).toEqual({ op: 'put' })
    expect(mergeRecord('companion', c1, { payload: { ...c1, crownedAt: T + 5 }, updatedAt: T + 1 })).toEqual({ op: 'skip' })
  })

  it('companion_item 与 quest 取最早 obtainedAt / claimedAt', () => {
    expect(mergeRecord('companion_item', { id: 'hat-santa', obtainedAt: T, updatedAt: T }, {
      payload: { id: 'hat-santa', obtainedAt: T - 1 }, updatedAt: T + 99,
    })).toEqual({ op: 'put' })
    expect(mergeRecord('quest', { id: 'w-2026-W52', claimedAt: T, updatedAt: T }, {
      payload: { id: 'w-2026-W52', claimedAt: T + 1 }, updatedAt: T + 99,
    })).toEqual({ op: 'skip' })
  })

  it('wish 走 LWW', () => {
    expect(mergeRecord('wish', { title: 'a', active: true, updatedAt: T }, {
      payload: { title: 'a', active: false }, updatedAt: T + 1,
    })).toEqual({ op: 'put' })
  })
})
