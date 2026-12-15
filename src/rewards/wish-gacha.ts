import type { WishRow } from '../data/db'
import { lsGet, lsSet } from '../data/storage'
import { pickWeighted } from '../data/pick-weighted'

export const WISH_COST_KEY = 'fzp.wishCost'
export const DEFAULT_WISH_COST = 2500
export const MIN_WISH_COST = 100
export const MAX_WISH_COST = 50000

export type WishTier = 'common' | 'rare'

export const WISH_TIER_ORDER: readonly WishTier[] = ['common', 'rare']
export const WISH_TIER_WEIGHT: Record<WishTier, number> = { common: 75, rare: 25 }

export const DEFAULT_WISH_PRESETS: readonly { titleKey: string; tier: WishTier }[] = [
  { titleKey: 'wish.preset.1', tier: 'common' },
  { titleKey: 'wish.preset.2', tier: 'common' },
  { titleKey: 'wish.preset.3', tier: 'common' },
  { titleKey: 'wish.preset.4', tier: 'common' },
  { titleKey: 'wish.preset.5', tier: 'rare' },
  { titleKey: 'wish.preset.6', tier: 'rare' },
]

export function sanitizeWishCost(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
  if (!Number.isFinite(n)) return DEFAULT_WISH_COST
  const rounded = Math.round(n)
  return Math.min(MAX_WISH_COST, Math.max(MIN_WISH_COST, rounded))
}

export function readWishCost(): number {
  return sanitizeWishCost(lsGet(WISH_COST_KEY))
}

export function writeWishCost(cost: number): number {
  const clean = sanitizeWishCost(cost)
  lsSet(WISH_COST_KEY, String(clean))
  return clean
}

/** 从有效愿望池里按普通 75% / 稀有 25% 权重随机抽 1 条（某档为空自动归一化到另一档） */
export function pickWish(wishes: readonly WishRow[], rand: number): WishRow | null {
  const active = wishes.filter((w) => w.active)
  return pickWeighted(active, (w) => w.tier, WISH_TIER_WEIGHT, WISH_TIER_ORDER, rand)
}
