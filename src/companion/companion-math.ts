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

export type EvolutionStage = 1 | 2 | 3

export interface LevelVisuals {
  level: number
  stage: EvolutionStage
  /** 幼年→成年微成长体型比例：Lv.1=0.86..Lv.5+=1.00 */
  bodyScale: number
  /** 脚底成长光环等级 */
  groundRing: 'none' | 'soft' | 'dashed' | 'star' | 'royal'
  /** 伴身漂浮星尘/爱心微粒数量（0..5） */
  particleCount: number
  /** 进化羽翼阶梯：0=无, 1=Lv.5-9 梦幻小羽翼, 2=Lv.10 满级极光圣翼 */
  wingTier: 0 | 1 | 2
  /** Lv.10 专属背后缓慢旋转星辰光轮 */
  celestialHalo: boolean
  /** 整体光彩层级（0..3） */
  glowTier: 0 | 1 | 2 | 3
}

const LEVEL_TABLE: readonly LevelVisuals[] = [
  { level: 1, stage: 1, bodyScale: 0.86, groundRing: 'none', particleCount: 0, wingTier: 0, celestialHalo: false, glowTier: 0 },
  { level: 2, stage: 1, bodyScale: 0.90, groundRing: 'soft', particleCount: 0, wingTier: 0, celestialHalo: false, glowTier: 0 },
  { level: 3, stage: 1, bodyScale: 0.94, groundRing: 'dashed', particleCount: 1, wingTier: 0, celestialHalo: false, glowTier: 0 },
  { level: 4, stage: 1, bodyScale: 0.98, groundRing: 'dashed', particleCount: 2, wingTier: 0, celestialHalo: false, glowTier: 1 },
  { level: 5, stage: 2, bodyScale: 1.00, groundRing: 'star', particleCount: 2, wingTier: 1, celestialHalo: false, glowTier: 1 },
  { level: 6, stage: 2, bodyScale: 1.00, groundRing: 'star', particleCount: 3, wingTier: 1, celestialHalo: false, glowTier: 1 },
  { level: 7, stage: 2, bodyScale: 1.00, groundRing: 'star', particleCount: 3, wingTier: 1, celestialHalo: false, glowTier: 2 },
  { level: 8, stage: 2, bodyScale: 1.00, groundRing: 'star', particleCount: 4, wingTier: 1, celestialHalo: false, glowTier: 2 },
  { level: 9, stage: 2, bodyScale: 1.00, groundRing: 'royal', particleCount: 4, wingTier: 1, celestialHalo: false, glowTier: 3 },
  { level: 10, stage: 3, bodyScale: 1.00, groundRing: 'royal', particleCount: 5, wingTier: 2, celestialHalo: true, glowTier: 3 },
]

/** 每级都有可感知成长细节，同时在 Lv.5 / Lv.10 触发重大形态进化 */
export function levelVisuals(level: number): LevelVisuals {
  const clamped = Math.max(1, Math.min(MAX_LEVEL, Number.isFinite(level) ? Math.floor(level) : 1))
  return LEVEL_TABLE[clamped - 1]
}
