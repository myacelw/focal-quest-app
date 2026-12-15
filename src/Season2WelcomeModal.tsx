import { useState } from 'react'
import { grantGiftItem } from './companion/companion-service'
import { playSfx } from './training/sfx'
import { useT } from './i18n'

/**
 * 圣诞第二季上线欢迎贺卡（仅对老用户或完成新手引导后的用户弹出一次）：
 * 赠送免费限定「🎅 圣诞帽」搭档装扮 + 速览 5 大新玩法。
 */
export function Season2WelcomeModal({
  onDone,
  onOpenCompanion,
}: {
  onDone: () => void
  onOpenCompanion?: () => void
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [claimed, setClaimed] = useState(false)

  async function onClaim() {
    if (busy || claimed) return
    setBusy(true)
    try {
      await grantGiftItem('hat-santa')
      playSfx('shiny')
      setClaimed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(51,40,90,0.62)',
        backdropFilter: 'blur(6px)',
        display: 'grid',
        placeItems: 'center',
        padding: 18,
      }}
    >
      <div
        className="fq-card fq-rise"
        style={{
          maxWidth: 380,
          width: '100%',
          padding: 22,
          textAlign: 'center',
          border: '2px solid #ff6b6b',
          background: 'linear-gradient(160deg, #fff5f5 0%, #fff 55%, #effdf7 100%)',
        }}
      >
        <div style={{ fontSize: 44, lineHeight: 1.1 }}>🎄🎁🎅</div>
        <h2 style={{ fontSize: 20, fontWeight: 800, marginTop: 8, color: 'var(--ink)' }}>{t('s2welcome.title')}</h2>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6, lineHeight: 1.6 }}>{t('s2welcome.sub')}</p>

        <div
          style={{
            marginTop: 14,
            padding: '12px 14px',
            borderRadius: 16,
            background: '#fff',
            border: '1px solid var(--line)',
            textAlign: 'left',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          <div>{t('s2welcome.f1')}</div>
          <div>{t('s2welcome.f2')}</div>
          <div>{t('s2welcome.f3')}</div>
          <div>{t('s2welcome.f4')}</div>
          <div>{t('s2welcome.f5')}</div>
        </div>

        {!claimed ? (
          <button
            className="fq-cta coral"
            disabled={busy}
            onClick={() => void onClaim()}
            style={{ width: '100%', marginTop: 16, fontSize: 15 }}
          >
            {t('s2welcome.cta')}
          </button>
        ) : (
          <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--violet)' }}>
              {t('s2welcome.claimedHint')}
            </div>
            {onOpenCompanion && (
              <button
                className="fq-cta coral"
                onClick={() => { onDone(); onOpenCompanion() }}
                style={{ width: '100%', fontSize: 15 }}
              >
                {t('s2welcome.goRoom')}
              </button>
            )}
            <button
              className="fq-btn"
              onClick={onDone}
              style={{ width: '100%', fontSize: 13 }}
            >
              {t('s2welcome.later')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
