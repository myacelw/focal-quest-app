import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  pickDailyQuests, evaluateDailyQuests, readDaySignals, recordQuestSignal, emptyDaySignals,
} from './quest-engine'
import type { SessionRow } from '../data/db'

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

function ses(over: Partial<SessionRow>): SessionRow {
  return {
    date: '2026-12-25', startedAtMs: 1, eye: 'left',
    answered: 20, correct: 18, flips: 18, elapsedSec: 180, acuity: 0.7, avgReactionMs: 2500,
    ...over,
  }
}

describe('pickDailyQuests', () => {
  it('每天固定 3 条，第 0 条为 checkin，后 2 条不重复且确定性生成', () => {
    const a = pickDailyQuests('2026-12-25', ['space', 'shrine'])
    const b = pickDailyQuests('2026-12-25', ['space', 'shrine'])
    expect(a).toEqual(b)
    expect(a).toHaveLength(3)
    expect(a[0].type).toBe('checkin')
    expect(new Set(a.map((q) => q.type)).size).toBe(3)
  })

  it('未解锁游戏皮肤时不抽取 skin 任务', () => {
    for (let d = 1; d <= 20; d++) {
      const qs = pickDailyQuests(`2026-12-${String(d).padStart(2, '0')}`, [])
      expect(qs.some((q) => q.type === 'skin')).toBe(false)
    }
  })
})

describe('evaluateDailyQuests & signals', () => {
  beforeEach(() => { installMemoryStorage() })
  afterEach(() => { delete (globalThis as unknown as Record<string, unknown>).localStorage })

  it('正确判定 6 种任务完成态（含跨日自动清零信号）', () => {
    recordQuestSignal('2026-12-25', { maxCombo: 16, skinUsed: 'space', challengeDone: true })
    expect(readDaySignals('2026-12-25').maxCombo).toBe(16)
    expect(readDaySignals('2026-12-26')).toEqual(emptyDaySignals('2026-12-26'))

    const quests = [
      { index: 0, type: 'checkin' as const },
      { index: 1, type: 'accuracy' as const },
      { index: 2, type: 'combo' as const },
      { index: 3, type: 'reaction' as const },
      { index: 4, type: 'skin' as const, skinId: 'space' },
      { index: 5, type: 'challenge' as const },
    ]
    const out = evaluateDailyQuests(
      quests,
      [ses({ answered: 20, correct: 19, avgReactionMs: 1800 })],
      true,
      readDaySignals('2026-12-25'),
    )
    expect(out).toEqual([true, true, true, true, true, true])
  })

  it('avgReactionMs 为 0（零答对哨兵）不误判为反应达标', () => {
    const out = evaluateDailyQuests(
      [{ index: 0, type: 'reaction' }],
      [ses({ answered: 0, correct: 0, avgReactionMs: 0 })],
      false,
      emptyDaySignals('2026-12-25'),
    )
    expect(out).toEqual([false])
  })
})
