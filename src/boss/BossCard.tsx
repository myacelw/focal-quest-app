import { useEffect, useState } from 'react'
import { toDateStr } from '../data/date-utils'
import { MonsterImage } from '../dex/MonsterImage'
import { getBossSnapshot, type BossSnapshot } from './boss-service'
import { useT } from '../i18n'

export function BossCard({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const [snap, setSnap] = useState<BossSnapshot | null>(null)

  useEffect(() => {
    void getBossSnapshot(toDateStr(new Date())).then(setSnap)
  }, [])

  if (!snap) return null

  const pct = Math.min(100, Math.round((snap.damage.totalDamage / snap.row.hpTarget) * 100))
  const name = snap.specialTitleKey
    ? `${t(snap.specialTitleKey)} · ${t(snap.monster.nameKey)}`
    : t(snap.monster.nameKey)

  return (
    <button
      onClick={onOpen}
      className="fq-card fq-rise"
      style={{
        width: '100%',
        textAlign: 'left',
        cursor: 'pointer',
        animationDelay: '0.14s',
        border: snap.damage.defeated ? '1.5px solid #ffb400' : '1.5px solid #d5c8ff',
        background: snap.damage.defeated
          ? 'linear-gradient(155deg, #fff9e6, #ffffff)'
          : 'linear-gradient(155deg, #f3efff, #ffffff 60%, #fff4f0)',
        padding: 14,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: 16,
            overflow: 'hidden',
            flexShrink: 0,
            padding: 4,
            background: snap.damage.defeated ? '#fff4cc' : '#2a214a',
            boxShadow: snap.damage.defeated
              ? '0 6px 14px -6px rgba(255,180,0,0.55)'
              : '0 6px 16px -6px rgba(108,75,240,0.5)',
          }}
        >
          <MonsterImage def={snap.monster} shiny={snap.damage.defeated} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: snap.damage.defeated ? '#c97a00' : 'var(--violet)' }}>
              {t('boss.homeTitle', { week: snap.row.weekKey })}
            </span>
            <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>→</span>
          </div>
          <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {name}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>
            <span>
              {snap.damage.defeated
                ? t('boss.defeatedBadge')
                : t('boss.hpRemain', { remain: snap.damage.remainHp, total: snap.row.hpTarget })}
            </span>
            <span>{t('boss.pctDealt', { pct })}</span>
          </div>
          <div className="fq-bar" style={{ marginTop: 4, height: 7 }}>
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
            <div style={{ fontSize: 11, color: 'var(--coral)', fontWeight: 700, marginTop: 5 }}>
              {t('boss.dailyCapReached')}
            </div>
          )}
        </div>
      </div>
    </button>
  )
}
