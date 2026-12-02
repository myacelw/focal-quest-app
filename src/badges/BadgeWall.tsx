import { useEffect, useState } from 'react'
import { db } from '../data/db'
import { BADGES, BADGES_S2, type BadgeDef, type Metric } from './badge-defs'
import { deriveStats, type BadgeStats } from './stats-derive'
import { syncBadges, getUnlockedIds } from './badge-service'
import { BadgeCard } from './BadgeCard'
import { DexWall } from '../dex/DexWall'
import { useT } from '../i18n'

const GROUPS_S1: Metric[] = ['maxStreak', 'totalSessions', 'totalSec', 'maxCpm', 'maxAccuracy', 'totalCorrect']

const GROUPS_S2: { key: string; filter: (b: BadgeDef) => boolean }[] = [
  { key: 'badges.s2cat.endurance', filter: (b) => ['maxStreak', 'totalSessions', 'totalSec', 'totalCorrect'].includes(b.metric) },
  { key: 'badges.s2cat.boss', filter: (b) => b.metric === 'bossDefeats' || b.metric === 'bossStreak' },
  { key: 'badges.s2cat.companion', filter: (b) => b.metric === 'crownedCompanions' },
  { key: 'badges.s2cat.quest', filter: (b) => b.metric === 'questChests' },
]

export type DexTab = 'badges' | 'dex'

export function BadgeWall({ initialTab = 'badges' }: { initialTab?: DexTab }) {
  const t = useT()
  const [tab, setTab] = useState<DexTab>(initialTab)

  return (
    <div className="fq-page fq-rise">
      <h2 className="fq-h2">{t('badges.title')}</h2>

      {/* tab 切换：并入勋章页，常驻导航保持 5 项不变 */}
      <div className="fq-seg" style={{ marginTop: 14, width: '100%', display: 'flex' }}>
        <button
          className={tab === 'badges' ? 'on' : ''}
          onClick={() => setTab('badges')}
          style={{ flex: 1 }}
        >
          {t('dex.tab.badges')}
        </button>
        <button
          className={tab === 'dex' ? 'on' : ''}
          onClick={() => setTab('dex')}
          style={{ flex: 1 }}
        >
          {t('dex.tab.dex')}
        </button>
      </div>

      {tab === 'badges' ? <BadgesTab /> : <DexWall />}
    </div>
  )
}

function BadgesTab() {
  const t = useT()
  const [unlocked, setUnlocked] = useState<Set<string> | null>(null)
  const [stats, setStats] = useState<BadgeStats | null>(null)
  const [season, setSeason] = useState<1 | 2>(1)

  useEffect(() => {
    ;(async () => {
      await syncBadges(Date.now())
      const [ids, sessions, checkins, bossWeeks, companions, questClaims] = await Promise.all([
        getUnlockedIds(),
        db.sessions.toArray(),
        db.checkins.toArray(),
        db.bossWeeks.toArray(),
        db.companions.toArray(),
        db.questClaims.toArray(),
      ])
      setUnlocked(ids)
      setStats(deriveStats(sessions, checkins, { bossWeeks, companions, questClaims }))
      // 第一季已 30/30 通关时默认展示第二季，第一季保留独立子标签永久纪念
      const s1Done = BADGES.every((b) => ids.has(b.id))
      if (s1Done) setSeason(2)
    })()
  }, [])

  if (unlocked === null || stats === null) return <div>{t('home.loading')}</div>

  const s1Count = BADGES.filter((b) => unlocked.has(b.id)).length
  const s2Count = BADGES_S2.filter((b) => unlocked.has(b.id)).length
  const curCount = season === 1 ? s1Count : s2Count
  const curTotal = season === 1 ? BADGES.length : BADGES_S2.length
  const pct = Math.round((curCount / curTotal) * 100)

  return (
    <>
      <div className="fq-seg" style={{ marginTop: 12, width: '100%', display: 'flex' }}>
        <button
          className={season === 1 ? 'on' : ''}
          onClick={() => setSeason(1)}
          style={{ flex: 1, padding: '7px 8px', fontSize: 13 }}
        >
          {t('badges.s1', { n: s1Count, total: BADGES.length })}
        </button>
        <button
          className={season === 2 ? 'on' : ''}
          onClick={() => setSeason(2)}
          style={{ flex: 1, padding: '7px 8px', fontSize: 13 }}
        >
          {t('badges.s2', { n: s2Count, total: BADGES_S2.length })}
        </button>
      </div>

      <div className="fq-card" style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 700, marginBottom: 10 }}>
          <span>{t('badges.unlocked', { n: curCount, total: curTotal })}</span>
          <span style={{ color: 'var(--violet)' }}>{pct}%</span>
        </div>
        <div className="fq-bar"><i style={{ width: `${pct}%` }} /></div>
      </div>

      {season === 1 ? (
        GROUPS_S1.map((g) => (
          <section key={g} style={{ marginTop: 22 }}>
            <div className="fq-card-title" style={{ fontSize: 15 }}>{t(`badges.cat.${g}`)}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {BADGES.filter((b) => b.metric === g).map((def) => (
                <BadgeCard key={def.id} def={def} unlocked={unlocked.has(def.id)} current={stats[def.metric]} />
              ))}
            </div>
          </section>
        ))
      ) : (
        GROUPS_S2.map((g) => (
          <section key={g.key} style={{ marginTop: 22 }}>
            <div className="fq-card-title" style={{ fontSize: 15 }}>{t(g.key)}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {BADGES_S2.filter(g.filter).map((def) => (
                <BadgeCard key={def.id} def={def} unlocked={unlocked.has(def.id)} current={stats[def.metric]} />
              ))}
            </div>
          </section>
        ))
      )}
    </>
  )
}
