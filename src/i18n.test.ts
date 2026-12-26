import { describe, it, expect } from 'vitest'
import { hasKey } from './i18n'
import { MONSTER_DEFS } from './dex/monster-defs'
import { BADGES_S2 } from './badges/badge-defs'

/** 云同步卡片用到的全部文案键 */
const SYNC_KEYS = [
  'settings.group.cloud', 'sync.title', 'sync.hint', 'sync.localOnly',
  'sync.tab.login', 'sync.tab.register', 'sync.email', 'sync.password', 'sync.invite',
  'sync.consent', 'sync.privacyOpen', 'sync.register', 'sync.login', 'sync.logout',
  'sync.logoutConfirm', 'sync.logoutHint', 'sync.working', 'sync.account', 'sync.myInvite',
  'sync.inviteHint', 'sync.inviteUsage', 'sync.inviteRotate', 'sync.inviteRotateConfirm',
  'sync.copy', 'sync.copied', 'sync.syncNow', 'sync.lastSynced',
  'sync.neverSynced', 'sync.syncOk', 'sync.syncFailed', 'sync.pending', 'sync.pendingNone',
  'sync.needRelogin', 'sync.noteNoRecovery', 'sync.mergeConfirm',
  'sync.err.badEmail', 'sync.err.badPassword', 'sync.err.badInvite', 'sync.err.inviteUsedUp',
  'sync.err.emailTaken', 'sync.err.badCredentials', 'sync.err.tooMany', 'sync.err.retry',
  'sync.err.quota', 'sync.err.unauthorized', 'sync.err.rejected', 'sync.err.network',
  'sync.err.forbidden',
]

/** 隐私政策页用到的全部文案键（6 节各有标题与正文） */
const PRIVACY_KEYS = [
  'privacy.title', 'privacy.updated', 'privacy.back', 'privacy.contact',
  ...[1, 2, 3, 4, 5, 6].flatMap((n) => [`privacy.s${n}.h`, `privacy.s${n}.b`]),
]

/** 其余新键（家长端超支提示，Task 12 用） */
const OTHER_KEYS = ['reward.overspend']

/** 竖屏适配新增文案（迭代 3d） */
const PORTRAIT_KEYS = ['train.rotateHint', 'train.screenTooSmall']

/** 标定页窄屏新增文案（迭代 3d） */
const CALIB_PORTRAIT_KEYS = [
  'calib.instructionShort', 'calib.edgeLong', 'calib.edgeShort',
  'calib.shortEdgeWhy', 'calib.cantSave', 'calib.savedMismatch',
]

/** 管理后台文案（迭代 3e） */
const ADMIN_KEYS = [
  'admin.title', 'admin.sub', 'admin.entry', 'admin.open', 'admin.loading', 'admin.error',
  'admin.denied', 'admin.refresh', 'admin.updatedAt',
  'admin.totals.users', 'admin.totals.records', 'admin.totals.tokens',
  'admin.dau', 'admin.wau', 'admin.mau', 'admin.openTitle', 'admin.openHint',
  'admin.dailyTitle', 'admin.kindsTitle', 'admin.kindsHint', 'admin.recentTitle', 'admin.recentInviter',
  'admin.recentNoInviter', 'admin.invitersTitle', 'admin.abuseTitle', 'admin.empty', 'admin.caveat',
  'admin.col.email', 'admin.col.at', 'admin.col.invited', 'admin.col.currentUsed',
  'admin.col.metric', 'admin.col.value',
  'admin.metric.register.ok', 'admin.metric.register.badcode', 'admin.metric.register.ratelimit',
  'admin.metric.register.quotaexhausted', 'admin.metric.login.ok', 'admin.metric.login.fail',
  'admin.metric.login.ratelimit', 'admin.metric.push.ok', 'admin.metric.active.user',
  'admin.metric.pushReject',
  'admin.metric.invite.rotate.ok', 'admin.metric.invite.rotate.ratelimit',
  ...['session', 'checkin', 'badge', 'monster', 'reward', 'redemption', 'exam']
    .map((k) => `admin.kind.${k}`),
]

/** 限时挑战文案（迭代 2·限时挑战） */
const CHALLENGE_KEYS = [
  'challenge.title', 'challenge.sub', 'challenge.notTraining',
  'challenge.homeCard', 'challenge.homeCardHint',
  'challenge.best', 'challenge.noBest', 'challenge.start',
  'challenge.ready', 'challenge.readyHint', 'challenge.paceHint',
  'challenge.score', 'challenge.time', 'challenge.timeout',
  'challenge.done', 'challenge.newRecord',
  'challenge.correctCount', 'challenge.wrongCount', 'challenge.timeoutCount',
  'challenge.bestStreak', 'challenge.again', 'challenge.back',
]

/** 训练完成门槛文案（2026-07-27） */
const GOAL_KEYS = [
  'goal.title', 'goal.progress', 'goal.short', 'goal.why', 'goal.noCheckin',
  'goal.streakWarn', 'goal.kept', 'goal.badgeStill', 'goal.retry', 'goal.later',
  'goal.settingsHint',
  'home.partial', 'repair.attempted',
  // 右眼末按钮改中性文案：不能承诺"完成并打卡"却落到"今天还差一点点"
  'train.finishRound',
]

/** 设置页「📐 视标与时长」折叠卡（spec §7.7：影响训练量的两项降低可达性） */
const TRAINING_LOAD_KEYS = ['settings.trainingLoad', 'settings.trainingLoadHint']

/** 卡册的界面文案键（不含 64 个卡名，那些单独校验） */
const CARD_UI_KEYS = [
  'card.pageTitle', 'card.homeCard', 'card.open', 'card.complete', 'card.allComplete',
  'card.notEnough', 'card.locked', 'card.progress', 'card.obtainedAt', 'card.got',
  'card.rarity.common', 'card.rarity.rare', 'card.rarity.shiny',
  'card.set.pony', 'card.set.deep',
]

/**
 * 64 个卡名。缺任何一条不会崩、只会回落到「套名 #编号」（CardAlbum.cardName），
 * 正因为这个兜底太安静，才需要一条断言把"漏了一半卡名"这种事捅出来。
 */
const CARD_NAME_KEYS = ['pony', 'deep'].flatMap((set) =>
  Array.from({ length: 32 }, (_, i) => `card.${set}.${String(i + 1).padStart(2, '0')}`),
)

/** 魔法森林皮肤 + 三个世界的新怪名 */
const FOREST_UI_KEYS = ['skin.forest', 'dex.world.forest', 'forest.counter', 'forest.reweaving']

/**
 * 全部怪兽名派生自 MONSTER_DEFS 本身（而非手抄一份 slug 清单）——
 * 手抄清单是快照式的：下次扩池忘了加 i18n 键，手抄清单里没有新 slug，
 * 这条测试照样绿。派生写法让覆盖面自动跟随扩池，参见 src/sync/kinds-parity.test.ts
 * 同类教训。
 */
const NEW_MONSTER_KEYS = MONSTER_DEFS.map((m) => m.nameKey)

/** 闪光变体文案 */
const SHINY_KEYS = ['dex.shiny', 'dex.shinyProgress', 'dex.shinyToggle', 'dex.normalToggle', 'dex.baseComplete']

/** 视标自适应文案 */
const OPTOTYPE_AUTO_KEYS = [
  'optoAuto.tightened', 'optoAuto.tightenedHint',
  'optoAuto.suggest', 'optoAuto.suggestHint', 'optoAuto.apply',
  'optoAuto.reverted', 'optoAuto.revertedHint',
  'optoAuto.suggestRevert', 'optoAuto.suggestRevertHint',
  'optoAuto.switch', 'optoAuto.switchHint',
  'optoAuto.lastAdjust', 'optoAuto.undo',
]

describe('云同步与隐私政策文案', () => {
  it('云同步 48 个文案键在 zh 与 en 字典里都存在（漏一份就会在另一种语言下回退成中文）', () => {
    expect(SYNC_KEYS.length).toBe(48)
    for (const k of SYNC_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('隐私政策 6 节文案在两种语言都存在（合规文本不能有空白节）', () => {
    for (const k of PRIVACY_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('其余新键在两种语言都存在', () => {
    for (const k of OTHER_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('竖屏适配新增文案在两种语言都存在', () => {
    for (const k of PORTRAIT_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('标定页窄屏新增 6 条文案在两种语言都存在', () => {
    expect(CALIB_PORTRAIT_KEYS.length).toBe(6)
    for (const k of CALIB_PORTRAIT_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('管理后台 52 个文案键在 zh 与 en 都存在（漏一份就会在另一种语言下回退成中文）', () => {
    expect(ADMIN_KEYS.length).toBe(52)
    for (const k of ADMIN_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('限时挑战 22 个文案键在 zh 与 en 都存在（漏一份就会在另一种语言下回退成中文）', () => {
    expect(CHALLENGE_KEYS.length).toBe(22)
    for (const k of CHALLENGE_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('训练完成门槛 14 个文案键在 zh 与 en 都存在（漏一份就会在另一种语言下回退成中文）', () => {
    expect(GOAL_KEYS.length).toBe(14)
    for (const k of GOAL_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
    // 旧的「完成并打卡 🎊」已被 train.finishRound 顶替，两份字典都不该再留着它
    expect(hasKey('zh', 'train.finishCheckin'), 'train.finishCheckin 应已删除').toBe(false)
    expect(hasKey('en', 'train.finishCheckin'), 'train.finishCheckin 应已删除').toBe(false)
  })

  it('设置页折叠卡 2 个文案键在 zh 与 en 都存在', () => {
    expect(TRAINING_LOAD_KEYS.length).toBe(2)
    for (const k of TRAINING_LOAD_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('卡册 15 个界面文案键在 zh 与 en 都存在（漏一份就会在另一种语言下回退成中文）', () => {
    expect(CARD_UI_KEYS.length).toBe(15)
    for (const k of CARD_UI_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('64 个卡名在 zh 与 en 都齐全（缺了只会静默回落成「套名 #编号」，不报错）', () => {
    expect(CARD_NAME_KEYS.length).toBe(64)
    for (const k of CARD_NAME_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('森林皮肤 4 个界面键在 zh 与 en 都存在', () => {
    expect(FOREST_UI_KEYS.length).toBe(4)
    for (const k of FOREST_UI_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('全部 82 个怪名在 zh 与 en 都齐全（缺了只会显示成 key 本身）', () => {
    expect(NEW_MONSTER_KEYS.length).toBe(82)
    for (const k of NEW_MONSTER_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('闪光变体 5 个文案键在 zh 与 en 都存在', () => {
    expect(SHINY_KEYS.length).toBe(5)
    for (const k of SHINY_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('视标自适应文案在 zh 与 en 都成对存在', () => {
    expect(OPTOTYPE_AUTO_KEYS.length).toBe(13)
    for (const k of OPTOTYPE_AUTO_KEYS) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('愿望扭蛋机文案在 zh 与 en 都成对存在', () => {
    const keys = [
      'wish.configTitle', 'wish.configHint', 'wish.costLabel', 'wish.saveCost', 'wish.costSaved',
      'wish.addTitle', 'wish.tier.common', 'wish.tier.rare', 'wish.seedBtn', 'wish.deleteConfirm',
      'wish.cardTitle', 'wish.cardSub', 'wish.poolSummary', 'wish.poolToggle', 'wish.spinBtn',
      'wish.spinning', 'wish.emptyPool', 'wish.gotCommon', 'wish.gotRare', 'wish.gotHint', 'wish.close',
      'wish.preset.1', 'wish.preset.2', 'wish.preset.3', 'wish.preset.4', 'wish.preset.5', 'wish.preset.6',
    ]
    for (const k of keys) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('周 Boss 讨伐战文案在 zh 与 en 都成对存在', () => {
    const keys = [
      'boss.special.christmas', 'boss.homeTitle', 'boss.defeatedBadge', 'boss.hpRemain',
      'boss.pctDealt', 'boss.ruleHint', 'boss.dailyCapReached', 'boss.hallTitle', 'boss.hpDetail', 'boss.eyeGuard',
      'boss.dailyBreakdown', 'boss.day.mon', 'boss.day.tue', 'boss.day.wed', 'boss.day.thu',
      'boss.day.fri', 'boss.day.sat', 'boss.day.sun', 'boss.trophyWall', 'boss.statsSummary',
      'boss.noDefeats', 'boss.justDefeated', 'boss.reportTitle',
    ]
    for (const k of keys) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })

  it('训练搭档与伙伴小屋文案在 zh 与 en 都成对存在', () => {
    const keys = [
      'comp.homeCard', 'comp.homeCardHint', 'comp.greetReady', 'comp.greetDone',
      'comp.roomTitle', 'comp.goTrain', 'comp.levelMax', 'comp.levelProgress',
      'comp.stage.1', 'comp.stage.2', 'comp.stage.3', 'comp.previewNow', 'comp.previewLv5', 'comp.previewLv10',
      'comp.fedTodayBtn', 'comp.feedBtn', 'comp.fedToast', 'comp.crownedToast',
      'comp.levelUpToast', 'comp.checkinXp', 'comp.crownedTag',
      'comp.tab.pick', 'comp.tab.shop', 'comp.tab.crown',
      'comp.slot.hat', 'comp.slot.face', 'comp.slot.body', 'comp.slot.aura', 'comp.slot.room', 'comp.stackHint',
      'comp.buy', 'comp.equip', 'comp.useRoom', 'comp.unequip', 'comp.inUse', 'comp.noCrowned',
      'comp.item.hat_santa', 'comp.item.hat_bow', 'comp.item.hat_star', 'comp.item.hat_crown',
      'comp.item.hat_glasses', 'comp.item.hat_wizard',
      'comp.item.face_round', 'comp.item.face_heart',
      'comp.item.body_star', 'comp.item.body_heart', 'comp.item.body_flower', 'comp.item.body_bell',
      'comp.item.aura_stardust', 'comp.item.aura_frost', 'comp.item.aura_rainbow', 'comp.item.aura_flame',
      'comp.item.room_candy', 'comp.item.room_starlight', 'comp.item.room_treehouse',
      'comp.item.room_coral', 'comp.item.room_christmas',
      'comp.pet.bunny', 'comp.pet.parrot', 'comp.pet.kitty', 'comp.pet.puppy', 'comp.pet.fox',
      'comp.pet.capybara', 'comp.pet.bear', 'comp.pet.hamster', 'comp.pet.lamb',
    ]
    for (const k of keys) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
    expect(hasKey('zh', 'comp.empty'), 'comp.empty 应已删除').toBe(false)
    expect(hasKey('en', 'comp.empty'), 'comp.empty 应已删除').toBe(false)
  })

  it('每日轻任务、勋章第二季、黑盒修复与圣诞欢迎贺卡文案在 zh 与 en 都成对存在', () => {
    const keys = [
      'nav.goSettings', 'home.skinNextHint', 'train.voiceOn', 'train.voiceOff',
      'train.pet.good1', 'train.pet.good2', 'train.pet.good3',
      'train.pet.combo1', 'train.pet.combo2', 'train.pet.bond1', 'train.pet.bond2',
      'train.pet.oops1', 'train.pet.oops2', 'train.pet.oops3',
      'settings.debug', 'sync.syncOkDetail', 'dex.ruleHint',
      'quest.title', 'quest.done', 'quest.todo', 'quest.todoReward', 'quest.claimStar', 'quest.claimedToast',
      'quest.openChestBtn', 'quest.chestOpenedToast', 'quest.chestDone', 'quest.chestHint',
      'quest.item.checkin', 'quest.item.accuracy', 'quest.item.combo',
      'quest.item.reaction', 'quest.item.skin', 'quest.item.challenge',
      'badges.s1', 'badges.s2',
      'badges.s2cat.endurance', 'badges.s2cat.boss', 'badges.s2cat.companion', 'badges.s2cat.quest',
      'unit.boss', 'unit.week', 'unit.companion', 'unit.chest',
      's2welcome.title', 's2welcome.sub',
      's2welcome.f1', 's2welcome.f2', 's2welcome.f3', 's2welcome.f4', 's2welcome.f5', 's2welcome.cta',
      's2welcome.claimedHint', 's2welcome.goRoom', 's2welcome.later',
      ...BADGES_S2.map((b) => `badge.${b.id}`),
    ]
    for (const k of keys) {
      expect(hasKey('zh', k), `zh 缺 ${k}`).toBe(true)
      expect(hasKey('en', k), `en 缺 ${k}`).toBe(true)
    }
  })
})
