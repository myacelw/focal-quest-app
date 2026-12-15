import type { SessionRow } from '../data/db'
import { lsGet, lsSet } from '../data/storage'

export const WEEKLY_CHEST_STARS = 10
export const CHEST_BONUS_POINTS = 500
export const CHEST_BONUS_XP = 50
export const QUEST_XP = 10
export const QUEST_DAY_KEY = 'fzp.questDay'

export type QuestType = 'checkin' | 'accuracy' | 'combo' | 'reaction' | 'skin' | 'challenge'

export interface DailyQuestDef {
  index: number
  type: QuestType
  skinId?: string
}

export interface DayQuestSignals {
  date: string
  maxCombo: number
  skinsUsed: string[]
  challengeDone: boolean
}

export function emptyDaySignals(dateStr: string): DayQuestSignals {
  return { date: dateStr, maxCombo: 0, skinsUsed: [], challengeDone: false }
}

export function readDaySignals(dateStr: string): DayQuestSignals {
  const raw = lsGet(QUEST_DAY_KEY)
  if (!raw) return emptyDaySignals(dateStr)
  try {
    const parsed = JSON.parse(raw) as Partial<DayQuestSignals>
    if (parsed.date !== dateStr) return emptyDaySignals(dateStr)
    return {
      date: dateStr,
      maxCombo: typeof parsed.maxCombo === 'number' && Number.isFinite(parsed.maxCombo) ? parsed.maxCombo : 0,
      skinsUsed: Array.isArray(parsed.skinsUsed) ? parsed.skinsUsed.filter((x): x is string => typeof x === 'string') : [],
      challengeDone: parsed.challengeDone === true,
    }
  } catch {
    return emptyDaySignals(dateStr)
  }
}

/** 上报当日轻任务信号（纯 localStorage，不写 Dexie，不触碰云同步或挑战页契约） */
export function recordQuestSignal(
  dateStr: string,
  patch: { maxCombo?: number; skinUsed?: string; challengeDone?: boolean },
): void {
  const cur = readDaySignals(dateStr)
  const next: DayQuestSignals = {
    date: dateStr,
    maxCombo: Math.max(cur.maxCombo, patch.maxCombo ?? 0),
    skinsUsed: patch.skinUsed && !cur.skinsUsed.includes(patch.skinUsed)
      ? [...cur.skinsUsed, patch.skinUsed]
      : cur.skinsUsed,
    challengeDone: cur.challengeDone || patch.challengeDone === true,
  }
  lsSet(QUEST_DAY_KEY, JSON.stringify(next))
}

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 确定性抽取每日 3 条护眼任务：第 0 条固定为完成今日打卡，其余 2 条从候选池不重复抽取 */
export function pickDailyQuests(dateStr: string, unlockedGameSkins: readonly string[]): DailyQuestDef[] {
  const pool: QuestType[] = ['accuracy', 'combo', 'reaction', 'challenge']
  if (unlockedGameSkins.length > 0) pool.push('skin')

  const h = hashStr(dateStr)
  const idx1 = h % pool.length
  const first = pool[idx1]
  const rest = pool.filter((_, i) => i !== idx1)
  const second = rest[(h >>> 4) % rest.length]

  const build = (index: number, type: QuestType): DailyQuestDef => {
    if (type !== 'skin') return { index, type }
    const skinId = unlockedGameSkins[(h >>> 8) % unlockedGameSkins.length]
    return { index, type, skinId }
  }

  return [
    { index: 0, type: 'checkin' },
    build(1, first),
    build(2, second),
  ]
}

export function evaluateDailyQuests(
  quests: readonly DailyQuestDef[],
  todaySessions: readonly SessionRow[],
  checkedInToday: boolean,
  signals: DayQuestSignals,
): boolean[] {
  return quests.map((q) => {
    switch (q.type) {
      case 'checkin':
        return checkedInToday
      case 'accuracy':
        return todaySessions.some((s) => s.answered >= 5 && s.correct / s.answered >= 0.95)
      case 'combo':
        return signals.maxCombo >= 15
      case 'reaction':
        return todaySessions.some((s) => (s.avgReactionMs ?? 0) > 0 && (s.avgReactionMs ?? 0) <= 2000)
      case 'skin':
        return Boolean(q.skinId && signals.skinsUsed.includes(q.skinId))
      case 'challenge':
        return signals.challengeDone
    }
  })
}
