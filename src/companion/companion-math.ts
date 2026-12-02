export const LEVEL_THRESHOLDS = [0, 40, 90, 150, 220, 300, 390, 490, 540, 600] as const
export const MAX_LEVEL = LEVEL_THRESHOLDS.length // 10
export const MAX_XP = LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1] // 600

export const XP_ON_CHECKIN = 30
export const XP_ON_SNACK = 20
export const SNACK_COST = 500

export function clampXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 0
  return Math.floor(xp)
}

export function levelFromXp(xp: number): number {
  const clean = clampXp(xp)
  let lv = 1
  for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
    if (clean >= LEVEL_THRESHOLDS[i]) lv = i + 1
  }
  return Math.min(MAX_LEVEL, lv)
}

export function isCrownedXp(xp: number): boolean {
  return clampXp(xp) >= MAX_XP
}

export interface XpProgress {
  level: number
  xp: number
  currentInLevel: number
  needInLevel: number
  pct: number
  crowned: boolean
}

export function xpProgress(xp: number): XpProgress {
  const clean = clampXp(xp)
  const level = levelFromXp(clean)
  const crowned = clean >= MAX_XP
  if (crowned || level >= MAX_LEVEL) {
    return { level: MAX_LEVEL, xp: clean, currentInLevel: 1, needInLevel: 1, pct: 100, crowned: true }
  }
  const base = LEVEL_THRESHOLDS[level - 1]
  const next = LEVEL_THRESHOLDS[level]
  const needInLevel = next - base
  const currentInLevel = Math.max(0, clean - base)
  const pct = Math.min(100, Math.round((currentInLevel / needInLevel) * 100))
  return { level, xp: clean, currentInLevel, needInLevel, pct, crowned: false }
}
