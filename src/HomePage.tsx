import { useEffect, useState } from 'react'
import { getHomeStats, type HomeStats } from './data/checkin'
import { toDateStr } from './data/date-utils'
import { SKINS, isSkinUnlocked, skinUnlockCost, getSkinId, setSkinId, RANDOM_SKIN_ID } from './skins/registry'
import { useCountUp } from './useCountUp'
import { asset } from './data/asset'
import { readPxPerMm } from './calibration/px-per-mm'
import { getDexProgress, type DexProgress } from './dex/dex-service'
import { getSetProgress, type SetProgress } from './cards/cards-service'
import { getAvailablePoints, getRepairStatus, doRepair, type RepairStatus } from './rewards/rewards-service'
import { useT } from './i18n'
import { ChallengeCard } from './challenge/ChallengeCard'
import { BossCard } from './boss/BossCard'
import { getActiveCompanion, type ActiveCompanionState } from './companion/companion-service'
import { CompanionAvatar } from './companion/CompanionAvatar'
import { QuestBoardCard } from './quests/QuestBoardCard'

/** 卡册入口卡的两个合计数（跨全部卡套） */
const cardOwned = (p: SetProgress[]): number => p.reduce((s, x) => s + x.owned, 0)
const cardTotal = (p: SetProgress[]): number => p.reduce((s, x) => s + x.total, 0)
import { challengeUnlocked } from './challenge/challenge-unlock'
import { readDurationSec } from './training/goal'

export function HomePage({ onStart, onOpenCalib, onOpenDex, onOpenRewards, onOpenCards, onOpenChallenge, onOpenBoss, onOpenCompanion }: { onStart: () => void; onOpenCalib?: () => void; onOpenDex: () => void; onOpenRewards: () => void; onOpenCards: () => void; onOpenChallenge: () => void; onOpenBoss: () => void; onOpenCompanion: () => void }) {
  const t = useT()
  const [stats, setStats] = useState<HomeStats | null>(null)
  const [dex, setDex] = useState<DexProgress | null>(null)
  const [cardProg, setCardProg] = useState<SetProgress[] | null>(null)
  const [available, setAvailable] = useState<number | null>(null)
  const [repair, setRepair] = useState<RepairStatus | null>(null)
  const [companion, setCompanion] = useState<ActiveCompanionState | null>(null)
  const [skinSel, setSkinSel] = useState(() => getSkinId())

  function refreshHome() {
    const today = toDateStr(new Date())
    // 传时长：首页要显示准确的当天门槛（"练了 12/30"）
    getHomeStats(today, readDurationSec()).then(setStats)
    void getDexProgress().then(setDex)
    void getSetProgress().then(setCardProg)
    void getAvailablePoints().then(setAvailable)
    void getRepairStatus(today).then(setRepair)
    void getActiveCompanion(today).then(setCompanion)
  }

  useEffect(() => {
    refreshHome()
  }, [])

  const tp = stats?.totalPoints ?? 0
  const streakN = useCountUp(stats?.streak ?? 0, 750, 'home.streak')
  const pointsN = useCountUp(tp, 750, 'home.totalPoints')
  const calibrated = readPxPerMm() !== null
  const lockedSkins = SKINS.filter((s) => !isSkinUnlocked(s.id, tp))
  const nextSkinNeed = lockedSkins.length > 0 ? Math.min(...lockedSkins.map((s) => skinUnlockCost(s.id))) - tp : 0

  return (
    <div className="fq-home">
      <div className="fq-home-blobs" aria-hidden />
      <div
        className="fq-home-content"
        style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '16px 20px 44px', maxWidth: 440, margin: '0 auto', textAlign: 'center' }}
      >
        {/* 英雄区：主视觉轻轻浮动 */}
        <div className="fq-rise">
          <img
            src={asset('/hero.webp')}
            alt="变焦大冒险 · FocalQuest"
            className="fq-float"
            style={{ width: '100%', maxWidth: 264, display: 'block', margin: '2px auto 8px', borderRadius: 20, boxShadow: '0 18px 40px -14px rgba(124,108,240,.5)' }}
          />
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>{t('home.tagline')}</div>
        </div>

        {/* 今日状态三态：已完成 / 练了但没练够 / 一点没练。
            第三态是训练完成门槛的配套——只说"今天还没练"会和统计页"今天 1 次"打架，
            而 correctToday > 0 这个条件保证答对 0 个时不会出现"今天练了 0/30"这种怪话。 */}
        <div
          className="fq-rise"
          style={{
            fontSize: 15,
            fontWeight: 800,
            color: stats?.checkedInToday ? 'var(--mint)' : stats && stats.correctToday > 0 ? 'var(--coral)' : 'var(--ink)',
            animationDelay: '0.05s',
          }}
        >
          {stats?.checkedInToday
            ? t('home.checkedToday')
            : stats && stats.correctToday > 0
              ? t('home.partial', { n: stats.correctToday, goal: stats.goalToday })
              : t('home.notYetToday')}
        </div>

        {/* 主行动：开始训练——呼吸光晕聚焦，一眼可点、不等数据加载 */}
        <div className="fq-rise" style={{ position: 'relative', animationDelay: '0.08s' }}>
          <div
            className="fq-startglow"
            aria-hidden
            style={{ position: 'absolute', inset: '-8px -6px', borderRadius: 28, background: 'linear-gradient(90deg, var(--violet), var(--coral))', filter: 'blur(20px)', zIndex: 0 }}
          />
          <button
            className="fq-cta"
            onClick={onStart}
            style={{ position: 'relative', zIndex: 1, width: '100%', fontSize: 22, fontWeight: 800, padding: '22px', borderRadius: 20, gap: 12 }}
          >
            {t('home.start')}
          </button>
        </div>

        {/* 训练前快速选皮肤（含随机）——就在开始按钮下方，不用进设置 */}
        <div className="fq-rise" style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', alignItems: 'center', animationDelay: '0.1s' }}>
          <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{t('home.skinPick')}</span>
          {SKINS.map((s) => {
            const on = isSkinUnlocked(s.id, tp)
            const sel = skinSel === s.id
            return (
              <button
                key={s.id}
                className="fq-chip"
                disabled={!on}
                onClick={() => { setSkinId(s.id); setSkinSel(s.id) }}
                style={{
                  cursor: on ? 'pointer' : 'not-allowed', fontWeight: 700, border: '1.5px solid transparent',
                  background: sel ? 'var(--violet)' : 'var(--chip-bg)', color: sel ? '#fff' : 'var(--violet)',
                  opacity: on ? 1 : 0.5,
                }}
              >
                {on ? '' : '🔒 '}{t(`skin.${s.id}`)}
              </button>
            )
          })}
          <button
            className="fq-chip"
            onClick={() => { setSkinId(RANDOM_SKIN_ID); setSkinSel(RANDOM_SKIN_ID) }}
            style={{
              cursor: 'pointer', fontWeight: 700, border: '1.5px solid transparent',
              background: skinSel === RANDOM_SKIN_ID ? 'var(--coral)' : 'var(--chip-bg)',
              color: skinSel === RANDOM_SKIN_ID ? '#fff' : 'var(--coral)',
            }}
          >
            {t('skin.random')}
          </button>
        </div>

        {nextSkinNeed > 0 && (
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: -6 }}>
            {t('home.skinNextHint', { n: nextSkinNeed })}
          </div>
        )}

        {!calibrated && (
          <button
            type="button"
            className="fq-btn"
            onClick={onOpenCalib}
            style={{ fontSize: 12, padding: '8px 12px', color: 'var(--violet)', borderColor: '#d8ccf3', background: '#faf8ff' }}
          >
            {t('home.calibHint')}
          </button>
        )}

        {/* 补签横幅：仅恰好漏 1 天时出现 */}
        {repair?.ok && (
          <div className="fq-card fq-rise" style={{ border: '1.5px solid var(--coral)', background: 'linear-gradient(135deg, #fff4ec, #fff)' }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>{t('repair.banner', { cost: repair.cost, streak: repair.streak })}</div>
            <button
              className="fq-cta coral"
              style={{ width: '100%' }}
              onClick={async () => {
                const ok = await doRepair(toDateStr(new Date()))
                if (ok) {
                  const today = toDateStr(new Date())
                  setStats(await getHomeStats(today, readDurationSec()))
                  setRepair(await getRepairStatus(today))
                  setAvailable(await getAvailablePoints())
                }
              }}
            >
              {t('repair.do')}
            </button>
          </div>
        )}
        {repair && !repair.ok && repair.reason === 'no-points' && (
          <div className="fq-card" style={{ color: 'var(--muted)', fontSize: 13 }}>{t('repair.noPoints', { cost: repair.cost })}</div>
        )}
        {repair && !repair.ok && repair.reason === 'month-limit' && (
          <div className="fq-card" style={{ color: 'var(--muted)', fontSize: 13 }}>{t('repair.monthLimit', { max: repair.monthlyMax })}</div>
        )}
        {repair && !repair.ok && repair.reason === 'attempted' && (
          <div className="fq-card" style={{ color: 'var(--muted)', fontSize: 13 }}>{t('repair.attempted')}</div>
        )}

        {/* 成绩小药丸：连续 / 累计 / 可用 */}
        <div className="fq-rise" style={{ display: 'flex', gap: 10, animationDelay: '0.12s' }}>
          <StatPill emoji="🔥" value={streakN} label={t('home.streak').replace('🔥 ', '')} tint="var(--coral)" />
          <StatPill emoji="⭐" value={pointsN} label={t('reward.total')} tint="var(--violet)" />
          <StatPill emoji="💎" value={available ?? '—'} label={t('reward.available')} tint="var(--mint)" />
        </div>

        {/* 限时挑战入口：只在当天已完成训练时出现（spec §7），未解锁则整卡不渲染 */}
        {challengeUnlocked(stats) && <ChallengeCard onOpen={onOpenChallenge} />}

        {/* 每周 Boss 讨伐战 */}
        <BossCard onOpen={onOpenBoss} />

        {/* 每日轻任务板 + 周宝箱 */}
        <QuestBoardCard onRewardChanged={refreshHome} />

        {/* 当前训练搭档问候卡 */}
        {companion && (
          <button
            onClick={onOpenCompanion}
            className="fq-card fq-rise"
            style={{
              width: '100%',
              textAlign: 'left',
              cursor: 'pointer',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              border: '1.5px solid #ffd1e1',
              background: 'linear-gradient(155deg, #fff2f6, #fff)',
            }}
          >
            <div style={{ flexShrink: 0 }}>
              <CompanionAvatar
                pet={companion.pet}
                hatId={companion.equip.hat}
                faceId={companion.equip.face}
                bodyId={companion.equip.body}
                auraId={companion.equip.aura}
                level={companion.progress.level}
                size={60}
              />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)' }}>
                {t(companion.pet.nameKey)}
                {companion.progress.crowned ? ' 👑' : ` · Lv.${companion.progress.level}`}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                {stats?.checkedInToday ? t('comp.greetDone') : t('comp.greetReady')}
              </div>
            </div>
            <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--coral)' }}>→</span>
          </button>
        )}

        {/* 入口：图鉴 | 奖励（两列，省纵向空间） */}
        <div className="fq-rise" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, animationDelay: '0.16s' }}>
          <button
            onClick={onOpenDex}
            className="fq-card"
            style={{ flex: '1 1 150px', textAlign: 'left', cursor: 'pointer', border: '1.5px solid var(--violet)', background: 'linear-gradient(160deg, #f3efff, #fff)', padding: 14 }}
          >
            <div style={{ fontSize: 20 }}>📖</div>
            <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>{t('dex.tab.dex').replace('📖 ', '')}</div>
            <div style={{ fontSize: 12, color: 'var(--violet)', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {dex ? `${dex.owned}/${dex.total}` : '—'}
              {dex && dex.shinyOwned > 0 && (
                <span style={{ marginLeft: 6, color: '#e0a400', fontWeight: 800 }}>✨{dex.shinyOwned}</span>
              )}
            </div>
            <div className="fq-bar" style={{ marginTop: 8 }}>
              <i style={{ width: `${dex ? Math.round((dex.owned / dex.total) * 100) : 0}%` }} />
            </div>
          </button>

          <button
            onClick={onOpenRewards}
            className="fq-card"
            style={{ flex: '1 1 150px', textAlign: 'left', cursor: 'pointer', border: '1.5px solid var(--coral)', background: 'linear-gradient(160deg, #fff2ec, #fff)', padding: 14 }}
          >
            <div style={{ fontSize: 20 }}>🎁</div>
            <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>{t('reward.homeCard').replace('🎁 ', '')}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>{t('reward.homeCardHint')}</div>
            <div style={{ fontSize: 13, color: 'var(--coral)', fontWeight: 800, marginTop: 8 }}>→</div>
          </button>

          {/* 卡册：与图鉴同级的第二个收藏系统（图鉴靠训练免费得，卡册花积分买）。
              刻意不进 NAV——第 6 个导航项会让英文导航在手机竖屏折行（见 src/nav.test.ts）。 */}
          <button
            onClick={onOpenCards}
            className="fq-card"
            style={{ flex: '1 1 150px', textAlign: 'left', cursor: 'pointer', border: '1.5px solid var(--lemon)', background: 'linear-gradient(160deg, #fffbe8, #fff)', padding: 14 }}
          >
            <div style={{ fontSize: 20 }}>🃏</div>
            <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>{t('card.homeCard').replace('🃏 ', '')}</div>
            <div style={{ fontSize: 12, color: 'var(--violet)', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {cardProg ? `${cardOwned(cardProg)}/${cardTotal(cardProg)}` : '—'}
            </div>
            <div className="fq-bar" style={{ marginTop: 8 }}>
              <i style={{ width: `${cardProg ? Math.round((cardOwned(cardProg) / cardTotal(cardProg)) * 100) : 0}%` }} />
            </div>
          </button>

          {/* 伙伴小屋：补齐 2×2 对称宫格第 4 格，仍不进常驻导航 */}
          <button
            onClick={onOpenCompanion}
            className="fq-card"
            style={{ flex: '1 1 150px', textAlign: 'left', cursor: 'pointer', border: '1.5px solid var(--mint)', background: 'linear-gradient(160deg, #e8fbf9, #fff)', padding: 14 }}
          >
            <div style={{ fontSize: 20 }}>🐾</div>
            <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>{t('comp.homeCard')}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>
              {companion ? `Lv.${companion.progress.level}` : t('comp.homeCardHint')}
            </div>
            <div style={{ fontSize: 13, color: 'var(--mint)', fontWeight: 800, marginTop: 8 }}>→</div>
          </button>
        </div>

      </div>
    </div>
  )
}

/** 首页成绩小药丸：emoji + 大数字 + 小标签 */
function StatPill({ emoji, value, label, tint }: { emoji: string; value: number | string; label: string; tint: string }) {
  return (
    <div style={{ flex: '1 1 0', minWidth: 0, background: '#fff', border: '1px solid var(--line)', borderRadius: 18, padding: '12px 6px', boxShadow: 'var(--shadow)' }}>
      <div style={{ fontSize: 17 }}>{emoji}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: tint, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</div>
    </div>
  )
}
