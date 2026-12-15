import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  DEFAULT_WISH_COST, MIN_WISH_COST, MAX_WISH_COST,
  sanitizeWishCost, readWishCost, writeWishCost, pickWish,
} from './wish-gacha'
import type { WishRow } from '../data/db'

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

function w(id: number, tier: 'common' | 'rare', active = true): WishRow {
  return { id, title: `w${id}`, tier, active, createdAt: id }
}

describe('sanitizeWishCost / readWishCost / writeWishCost', () => {
  beforeEach(() => { installMemoryStorage() })
  afterEach(() => { delete (globalThis as unknown as Record<string, unknown>).localStorage })

  it('缺省与脏值回到默认 2500', () => {
    expect(sanitizeWishCost(null)).toBe(DEFAULT_WISH_COST)
    expect(sanitizeWishCost('abc')).toBe(DEFAULT_WISH_COST)
    expect(sanitizeWishCost('')).toBe(DEFAULT_WISH_COST)
    expect(readWishCost()).toBe(DEFAULT_WISH_COST)
  })

  it('钳制在合法范围并取整', () => {
    expect(sanitizeWishCost(10)).toBe(MIN_WISH_COST)
    expect(sanitizeWishCost(999999)).toBe(MAX_WISH_COST)
    expect(writeWishCost(3200.4)).toBe(3200)
    expect(readWishCost()).toBe(3200)
  })
})

describe('pickWish', () => {
  it('只从 active 愿望里抽，池空返回 null', () => {
    expect(pickWish([], 0.5)).toBeNull()
    expect(pickWish([w(1, 'common', false)], 0.5)).toBeNull()
  })

  it('按权重选档（普通 75% / 稀有 25%）', () => {
    const pool = [w(1, 'common'), w(2, 'rare')]
    expect(pickWish(pool, 0.1)?.id).toBe(1)
    expect(pickWish(pool, 0.85)?.id).toBe(2)
  })

  it('只有稀有或只有普通时自动归一化回落，不返回 null', () => {
    expect(pickWish([w(2, 'rare')], 0.05)?.id).toBe(2)
    expect(pickWish([w(1, 'common')], 0.99)?.id).toBe(1)
  })
})
