import { useEffect, useState } from 'react'
import type { BossWeekRow } from '../data/db'
import { toDateStr } from '../data/date-utils'
import { getMonsterDef, MONSTER_DEFS } from '../dex/monster-defs'
import { MonsterImage } from '../dex/MonsterImage'
import { getBossSnapshot, listBossDefeats, type BossSnapshot } from './boss-service'
import { computeBossStats } from './boss-engine'
import { useT } from '../i18n'

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

export function BossHallPage({ onBack, onStartTrain }: { onBack: () => void; onStartTrain?: () => void }) {
  const t = useT()
  const [snap, setSnap] = useState<BossSnapshot | null>(null)
  const [defeats, setDefeats] = useState<BossWeekRow[]>([])

  useEffect(() => {
    const today = toDateStr(new Date())
    void Promise.all([getBossSnapshot(today), listBossDefeats()]).then(([s, d]) => {
      setSnap(s)
      setDefeats(d)
    })
  }, [])

  if (!snap) return <div className="fq-page">{t('home.loading')}</div>

  const pct = Math.min(100, Math.round((snap.damage.totalDamage / snap.row.hpTarget) * 100))
  const name = snap.specialTitleKey
    ? `${t(snap.specialTitleKey)} · ${t(snap.monster.nameKey)}`
    : t(snap.monster.nameKey)
  const stats = computeBossStats(defeats)

  return (
    <div className="fq-page fq-rise">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button className="fq-btn" onClick={onBack} style={{ padding: '6px 12px', fontSize: 13 }}>
          {t('privacy.back')}
        </button>
        <h2 className="fq-h2">{t('boss.hallTitle')}</h2>
      </div>

      {/* 本周 Boss 主卡片 */}
      <div
        className="fq-card"
        style={{
          marginTop: 14,
          textAlign: 'center',
          border: snap.damage.defeated ? '2px solid #ffb400' : '1.5px solid #d5c8ff',
          background: snap.damage.defeated
            ? 'linear-gradient(160deg, #fff9e6, #fff)'
            : 'linear-gradient(160deg, #f3efff, #fff 60%, #fff4f0)',
        }}
      >
        <div style={{ fontSize: 12, fontWeight: 800, color: snap.damage.defeated ? '#c97a00' : 'var(--violet)' }}>
          {t('boss.homeTitle', { week: snap.row.weekKey })}
        </div>
        <div
          style={{
            width: 96,
            height: 96,
            margin: '10px auto',
            borderRadius: 24,
            padding: 8,
            background: snap.damage.defeated ? '#fff3cc' : '#2a214a',
            boxShadow: '0 12px 24px -10px rgba(108,75,240,0.45)',
          }}
        >
          <MonsterImage def={snap.monster} shiny={snap.damage.defeated} />
        </div>
        <div style={{ fontSize: 19, fontWeight: 800, color: 'var(--ink)' }}>{name}</div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>
          {snap.damage.defeated
            ? t('boss.defeatedBadge')
            : t('boss.hpDetail', { dmg: snap.damage.totalDamage, total: snap.row.hpTarget, remain: snap.damage.remainHp })}
        </div>
        <div className="fq-bar" style={{ marginTop: 10, height: 11 }}>
          <i
            style={{
              width: `${pct}%`,
              background: snap.damage.defeated
                ? 'linear-gradient(90deg, #ffd93d, #ff9f1c)'
                : 'linear-gradient(90deg, #8b6cff, #ff6b6b)',
            }}
          />
        </div>
        {snap.damage.hitDailyCap && (
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--coral)', marginTop: 10 }}>
            {t('boss.dailyCapReached')}
          </div>
        )}
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10, lineHeight: 1.5 }}>
          {t('boss.ruleHint')}
        </p>
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6, lineHeight: 1.5 }}>
          {t('boss.eyeGuard', { cap: snap.damage.dailyCap })}
        </p>
        {snap.damage.totalDamage === 0 && onStartTrain && (
          <button className="fq-cta" style={{ width: '100%', marginTop: 12 }} onClick={onStartTrain}>
            {t('home.start')}
          </button>
        )}
      </div>

      {/* 本周每日伤害分布 */}
      <div className="fq-card" style={{ marginTop: 14 }}>
        <div className="fq-card-title">{t('boss.dailyBreakdown')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6, textAlign: 'center', alignItems: 'end', height: 96 }}>
          {snap.damage.days.map((d, i) => {
            const hPct = snap.damage.dailyCap > 0 ? Math.min(100, Math.round((d.capped / snap.damage.dailyCap) * 100)) : 0
            return (
              <div key={d.date} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: d.capped > 0 ? 'var(--violet)' : 'var(--muted)' }}>
                  {d.capped}
                </div>
                <div style={{ width: '100%', height: 54, background: 'var(--line)', borderRadius: 8, display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: '100%',
                      height: `${hPct}%`,
                      background: d.raw >= snap.damage.dailyCap
                        ? 'linear-gradient(180deg, #ff8a5b, #ff6b6b)'
                        : 'linear-gradient(180deg, #8b6cff, #6c4bf0)',
                      borderRadius: 8,
                    }}
                  />
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  {t(`boss.day.${WEEKDAYS[i]}`)}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 历史讨伐印章墙 */}
      <div className="fq-card" style={{ marginTop: 14 }}>
        <div className="fq-card-title" style={{ justifyContent: 'space-between' }}>
          <span>{t('boss.trophyWall')}</span>
          <span style={{ fontSize: 12, color: 'var(--violet)' }}>
            {t('boss.statsSummary', { total: stats.totalDefeats, streak: stats.maxBossStreak })}
          </span>
        </div>
        {defeats.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>{t('boss.noDefeats')}</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 10 }}>
            {defeats.map((d) => {
              const m = getMonsterDef(d.bossMonsterId) ?? MONSTER_DEFS[0]
              return (
                <div
                  key={d.weekKey}
                  style={{
                    border: '1.5px solid #ffd93d',
                    borderRadius: 14,
                    padding: '10px 6px',
                    textAlign: 'center',
                    background: 'linear-gradient(160deg, #fffbe8, #fff)',
                  }}
                >
                  <div style={{ width: 48, height: 48, margin: '0 auto' }}>
                    <MonsterImage def={m} shiny />
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 800, marginTop: 4 }}>{t(m.nameKey)}</div>
                  <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>{d.weekKey}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
