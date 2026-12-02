import type { SessionRow, CheckinRow, BossWeekRow, CompanionRow, QuestClaimRow } from '../data/db'
import { cpm } from '../training/cpm'
import { computeBossStats } from '../boss/boss-engine'
import { isCrownedXp } from '../companion/companion-math'
import { baseIdOf } from '../dex/monster-defs'

export interface BadgeStats {
  maxStreak: number
  totalSessions: number
  totalSec: number
  maxCpm: number
  maxAccuracy: number
  totalCorrect: number
  bossDefeats: number
  bossStreak: number
  crownedCompanions: number
  questChests: number
}

export interface ExtraBadgeSources {
  bossWeeks?: readonly BossWeekRow[]
  companions?: readonly CompanionRow[]
  questClaims?: readonly QuestClaimRow[]
}

export function deriveStats(
  sessions: SessionRow[],
  checkins: CheckinRow[],
  extra?: ExtraBadgeSources,
): BadgeStats {
  const boss = computeBossStats(extra?.bossWeeks ?? [])
  const crownedSet = new Set(
    (extra?.companions ?? [])
      .filter((c) => c.crownedAt !== undefined || isCrownedXp(c.xp))
      .map((c) => baseIdOf(c.monsterId)),
  )
  const questChests = (extra?.questClaims ?? []).filter((q) => q.kind === 'chest').length

  return {
    maxStreak: checkins.reduce((m, c) => Math.max(m, c.streak), 0),
    totalSessions: sessions.length,
    totalSec: sessions.reduce((a, s) => a + s.elapsedSec, 0),
    maxCpm: sessions.reduce((m, s) => Math.max(m, cpm(s.flips, s.elapsedSec)), 0),
    maxAccuracy: sessions.reduce((m, s) => (s.answered >= 5 ? Math.max(m, s.correct / s.answered) : m), 0),
    totalCorrect: sessions.reduce((a, s) => a + s.correct, 0),
    bossDefeats: boss.totalDefeats,
    bossStreak: boss.maxBossStreak,
    crownedCompanions: crownedSet.size,
    questChests,
  }
}
