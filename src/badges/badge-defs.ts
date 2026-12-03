export type Rarity = 'bronze' | 'silver' | 'gold' | 'rainbow'
export type Metric =
  | 'maxStreak' | 'totalSessions' | 'totalSec' | 'maxCpm' | 'maxAccuracy' | 'totalCorrect'
  | 'bossDefeats' | 'bossStreak' | 'crownedCompanions' | 'questChests'

export interface BadgeDef {
  id: string
  name: string
  emoji: string
  metric: Metric
  threshold: number
  rarity: Rarity
  season?: 1 | 2
  /** 预留：日后若为第二季补 AI 宫格图，填此字段即可零逻辑切换 */
  sprite?: { sheet: number; row: number; col: number }
}

export const BADGES: BadgeDef[] = [
  { id: 'streak-2', name: '小火苗', emoji: '🌟', metric: 'maxStreak', threshold: 2, rarity: 'bronze' },
  { id: 'streak-3', name: '闪闪萤火虫', emoji: '✨', metric: 'maxStreak', threshold: 3, rarity: 'bronze' },
  { id: 'streak-5', name: '暖暖小太阳', emoji: '🔆', metric: 'maxStreak', threshold: 5, rarity: 'bronze' },
  { id: 'streak-7', name: '一周小火龙', emoji: '🔥', metric: 'maxStreak', threshold: 7, rarity: 'bronze' },
  { id: 'streak-10', name: '十日星星侠', emoji: '⭐', metric: 'maxStreak', threshold: 10, rarity: 'silver' },
  { id: 'streak-15', name: '半月月亮猫', emoji: '🎖️', metric: 'maxStreak', threshold: 15, rarity: 'silver' },
  { id: 'streak-21', name: '习惯小水晶', emoji: '💠', metric: 'maxStreak', threshold: 21, rarity: 'silver' },
  { id: 'streak-30', name: '月度小皇冠', emoji: '👑', metric: 'maxStreak', threshold: 30, rarity: 'gold' },
  { id: 'streak-60', name: '双月钻石龙', emoji: '💎', metric: 'maxStreak', threshold: 60, rarity: 'gold' },
  { id: 'streak-100', name: '百日彩虹凤凰', emoji: '🏵️', metric: 'maxStreak', threshold: 100, rarity: 'rainbow' },
  { id: 'sessions-1', name: '破土小芽', emoji: '🌱', metric: 'totalSessions', threshold: 1, rarity: 'bronze' },
  { id: 'sessions-5', name: '冒险小苗', emoji: '🌿', metric: 'totalSessions', threshold: 5, rarity: 'bronze' },
  { id: 'sessions-10', name: '大力小勇士', emoji: '💪', metric: 'totalSessions', threshold: 10, rarity: 'silver' },
  { id: 'sessions-25', name: '机灵小工匠', emoji: '🔧', metric: 'totalSessions', threshold: 25, rarity: 'silver' },
  { id: 'sessions-50', name: '半百小冠军', emoji: '🏆', metric: 'totalSessions', threshold: 50, rarity: 'gold' },
  { id: 'sessions-100', name: '百炼小铁人', emoji: '⚙️', metric: 'totalSessions', threshold: 100, rarity: 'gold' },
  { id: 'sessions-200', name: '训练大师石像', emoji: '🗿', metric: 'totalSessions', threshold: 200, rarity: 'rainbow' },
  { id: 'time-30m', name: '小闹钟卫士', emoji: '⏱️', metric: 'totalSec', threshold: 1800, rarity: 'bronze' },
  { id: 'time-2h', name: '沙漏小精灵', emoji: '⌛', metric: 'totalSec', threshold: 7200, rarity: 'silver' },
  { id: 'time-10h', name: '时光老爷爷钟', emoji: '🕰️', metric: 'totalSec', threshold: 36000, rarity: 'gold' },
  { id: 'cpm-6', name: '稳稳小乌龟', emoji: '🐢', metric: 'maxCpm', threshold: 6, rarity: 'bronze' },
  { id: 'cpm-8', name: '蹦跳小兔子', emoji: '🐰', metric: 'maxCpm', threshold: 8, rarity: 'bronze' },
  { id: 'cpm-10', name: '疾风小猎豹', emoji: '🐆', metric: 'maxCpm', threshold: 10, rarity: 'silver' },
  { id: 'cpm-12', name: '冲天小火箭', emoji: '🚀', metric: 'maxCpm', threshold: 12, rarity: 'gold' },
  { id: 'cpm-15', name: '闪电小超人', emoji: '⚡', metric: 'maxCpm', threshold: 15, rarity: 'rainbow' },
  { id: 'acc-90', name: '神箭小射手', emoji: '🎯', metric: 'maxAccuracy', threshold: 0.9, rarity: 'silver' },
  { id: 'acc-100', name: '火眼金睛', emoji: '💯', metric: 'maxAccuracy', threshold: 1.0, rarity: 'rainbow' },
  { id: 'correct-100', name: '百题小学霸', emoji: '✅', metric: 'totalCorrect', threshold: 100, rarity: 'silver' },
  { id: 'correct-500', name: '五百智慧星', emoji: '📗', metric: 'totalCorrect', threshold: 500, rarity: 'gold' },
  { id: 'correct-1000', name: '千题大博士', emoji: '📚', metric: 'totalCorrect', threshold: 1000, rarity: 'rainbow' },
]

/** 第二季 · 大师篇（24 枚）：进阶长期里程碑 + 周 Boss + 伙伴羁绊 + 周任务宝箱 */
export const BADGES_S2: BadgeDef[] = [
  // 进阶连续天数
  { id: 'streak-150', name: '百五守护星', emoji: '🌠', metric: 'maxStreak', threshold: 150, rarity: 'gold', season: 2, sprite: { sheet: 3, row: 0, col: 0 } },
  { id: 'streak-200', name: '双百极光翼', emoji: '🪽', metric: 'maxStreak', threshold: 200, rarity: 'gold', season: 2, sprite: { sheet: 3, row: 0, col: 1 } },
  { id: 'streak-365', name: '周年星辰冠', emoji: '🌌', metric: 'maxStreak', threshold: 365, rarity: 'rainbow', season: 2, sprite: { sheet: 3, row: 0, col: 2 } },
  // 进阶训练节数
  { id: 'sessions-300', name: '三百航行者', emoji: '🧭', metric: 'totalSessions', threshold: 300, rarity: 'silver', season: 2, sprite: { sheet: 3, row: 0, col: 3 } },
  { id: 'sessions-500', name: '五百骑士团', emoji: '🛡️', metric: 'totalSessions', threshold: 500, rarity: 'gold', season: 2, sprite: { sheet: 3, row: 1, col: 0 } },
  { id: 'sessions-1000', name: '千节传奇星', emoji: '🔱', metric: 'totalSessions', threshold: 1000, rarity: 'rainbow', season: 2, sprite: { sheet: 3, row: 1, col: 1 } },
  // 进阶累计时长
  { id: 'time-20h', name: '二十时风铃', emoji: '🎐', metric: 'totalSec', threshold: 72000, rarity: 'silver', season: 2, sprite: { sheet: 3, row: 1, col: 2 } },
  { id: 'time-50h', name: '五十时日晷', emoji: '☀️', metric: 'totalSec', threshold: 180000, rarity: 'gold', season: 2, sprite: { sheet: 3, row: 1, col: 3 } },
  { id: 'time-100h', name: '百时圣殿钟', emoji: '🏰', metric: 'totalSec', threshold: 360000, rarity: 'rainbow', season: 2, sprite: { sheet: 3, row: 2, col: 0 } },
  // 进阶累计答对
  { id: 'correct-20000', name: '两万星海盾', emoji: '💠', metric: 'totalCorrect', threshold: 20000, rarity: 'silver', season: 2, sprite: { sheet: 3, row: 2, col: 1 } },
  { id: 'correct-50000', name: '五万银河剑', emoji: '🗡️', metric: 'totalCorrect', threshold: 50000, rarity: 'gold', season: 2, sprite: { sheet: 3, row: 2, col: 2 } },
  { id: 'correct-100000', name: '十万宇宙王', emoji: '👑', metric: 'totalCorrect', threshold: 100000, rarity: 'rainbow', season: 2, sprite: { sheet: 3, row: 2, col: 3 } },
  // 周 Boss 讨伐
  { id: 'boss-1', name: '初斩周魔兽', emoji: '⚔️', metric: 'bossDefeats', threshold: 1, rarity: 'bronze', season: 2, sprite: { sheet: 3, row: 3, col: 0 } },
  { id: 'boss-4', name: '月度讨伐手', emoji: '🏹', metric: 'bossDefeats', threshold: 4, rarity: 'silver', season: 2, sprite: { sheet: 3, row: 3, col: 1 } },
  { id: 'boss-12', name: '四季猎龙人', emoji: '🐉', metric: 'bossDefeats', threshold: 12, rarity: 'gold', season: 2, sprite: { sheet: 3, row: 3, col: 2 } },
  { id: 'boss-26', name: '半年镇守官', emoji: '🦁', metric: 'bossDefeats', threshold: 26, rarity: 'rainbow', season: 2, sprite: { sheet: 3, row: 3, col: 3 } },
  { id: 'boss-streak-4', name: '四周连捷旗', emoji: '🚩', metric: 'bossStreak', threshold: 4, rarity: 'silver', season: 2, sprite: { sheet: 4, row: 0, col: 0 } },
  { id: 'boss-streak-8', name: '八周不败印', emoji: '🏅', metric: 'bossStreak', threshold: 8, rarity: 'gold', season: 2, sprite: { sheet: 4, row: 0, col: 1 } },
  // 伙伴羁绊
  { id: 'crown-1', name: '首位满级伴', emoji: '🐾', metric: 'crownedCompanions', threshold: 1, rarity: 'bronze', season: 2, sprite: { sheet: 4, row: 0, col: 2 } },
  { id: 'crown-3', name: '三冠小队长', emoji: '🎀', metric: 'crownedCompanions', threshold: 3, rarity: 'silver', season: 2, sprite: { sheet: 4, row: 0, col: 3 } },
  { id: 'crown-8', name: '八方羁绊王', emoji: '🌟', metric: 'crownedCompanions', threshold: 8, rarity: 'gold', season: 2, sprite: { sheet: 4, row: 1, col: 0 } },
  // 周任务宝箱
  { id: 'chest-1', name: '首启幸运箱', emoji: '🎁', metric: 'questChests', threshold: 1, rarity: 'bronze', season: 2, sprite: { sheet: 4, row: 1, col: 1 } },
  { id: 'chest-4', name: '月度满星礼', emoji: '💫', metric: 'questChests', threshold: 4, rarity: 'silver', season: 2, sprite: { sheet: 4, row: 1, col: 2 } },
  { id: 'chest-12', name: '宝藏大玩家', emoji: '💎', metric: 'questChests', threshold: 12, rarity: 'gold', season: 2, sprite: { sheet: 4, row: 1, col: 3 } },
]

export const ALL_BADGES: BadgeDef[] = [...BADGES, ...BADGES_S2]
