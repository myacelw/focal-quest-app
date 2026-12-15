import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { RewardRow, RedemptionRow, WishRow } from '../data/db'
import { listRewards, getAvailablePoints, requestRedemption, listRedemptions, cancelRedemption } from './rewards-service'
import { listWishes, spinWishGacha } from './wish-service'
import { readWishCost } from './wish-gacha'
import { playSfx } from '../training/sfx'
import { useT } from '../i18n'
import { getCompanionItem } from '../companion/companion-defs'

/** 兑换记录里的 title 对系统类消费存的是 slug（pack/repair/snack/物品 id），展示时才本地化 */
function redemptionTitle(h: RedemptionRow, t: (k: string, p?: Record<string, string | number>) => string): string {
  if (h.kind === 'shop') {
    const item = getCompanionItem(h.title)
    return item ? t(item.nameKey) : h.title
  }
  if (h.kind === 'pack' || h.kind === 'repair' || h.kind === 'snack') return t(`reward.kind.${h.kind}`)
  return h.title
}

export function RewardsPage({ onBack, onOpenSettings }: { onBack?: () => void; onOpenSettings?: () => void }) {
  const t = useT()
  const [rewards, setRewards] = useState<RewardRow[] | null>(null)
  const [available, setAvailable] = useState(0)
  const [history, setHistory] = useState<RedemptionRow[]>([])
  const [wishes, setWishes] = useState<WishRow[]>([])
  const [showPool, setShowPool] = useState(false)
  const [spinning, setSpinning] = useState(false)
  const spinningRef = useRef(false)
  const [wonWish, setWonWish] = useState<WishRow | null>(null)

  const wishCost = readWishCost()

  async function refresh() {
    const [rws, av, hist, ws] = await Promise.all([
      listRewards(), getAvailablePoints(), listRedemptions(), listWishes(),
    ])
    setRewards(rws)
    setAvailable(av)
    setHistory(hist)
    setWishes(ws)
  }
  useEffect(() => { void refresh() }, [])

  async function onRedeem(r: RewardRow) {
    const ok = await requestRedemption(r.id!)
    if (ok) await refresh()
  }

  async function onSpin() {
    if (spinningRef.current || spinning || wishes.length === 0 || available < wishCost) return
    spinningRef.current = true
    setSpinning(true)
    try {
      await new Promise((r) => setTimeout(r, 450))
      const res = await spinWishGacha()
      if (res.ok) {
        playSfx(res.wish.tier === 'rare' ? 'shiny' : 'badge')
        setWonWish(res.wish)
        await refresh()
      }
    } finally {
      spinningRef.current = false
      setSpinning(false)
    }
  }

  if (rewards === null) return <div className="fq-page">{t('home.loading')}</div>

  const rareCount = wishes.filter((w) => w.tier === 'rare').length
  const canSpin = !spinning && wishes.length > 0 && available >= wishCost

  return (
    <div className="fq-page fq-rise">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {onBack && (
          <button className="fq-btn" onClick={onBack} style={{ padding: '6px 12px', fontSize: 13 }}>
            {t('privacy.back')}
          </button>
        )}
        <h2 className="fq-h2">{t('reward.pageTitle')}</h2>
      </div>

      {/* 可用积分 */}
      <div className="fq-card" style={{ marginTop: 14, textAlign: 'center' }}>
        <div style={{ fontSize: 34, fontWeight: 800, color: 'var(--violet)' }}>{available}</div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{t('reward.available')}</div>
      </div>

      {/* 🎁 愿望扭蛋机 */}
      <div
        className="fq-card"
        style={{
          marginTop: 14,
          border: '1.5px solid #ffd93d',
          background: 'linear-gradient(155deg, #fffbe8 0%, #fff 55%, #f5f0ff 100%)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>{t('wish.cardTitle')}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{t('wish.cardSub', { cost: wishCost })}</div>
          </div>
          <div style={{ fontSize: 30, transition: 'transform 0.3s ease', transform: spinning ? 'rotate(20deg) scale(1.15)' : 'none' }}>
            🔮
          </div>
        </div>

        {wishes.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span>{t('wish.emptyPool')}</span>
            {onOpenSettings && (
              <button className="fq-btn" style={{ padding: '5px 10px', fontSize: 12 }} onClick={onOpenSettings}>
                {t('nav.goSettings')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 12 }}>
              <span style={{ color: 'var(--ink)', fontWeight: 600 }}>
                {t('wish.poolSummary', { n: wishes.length, rare: rareCount })}
              </span>
              <button
                type="button"
                className="fq-btn"
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setShowPool((v) => !v)}
              >
                {t('wish.poolToggle')}
              </button>
            </div>

            {showPool && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {wishes.map((w) => (
                  <span
                    key={w.id}
                    className="fq-chip"
                    style={{
                      fontSize: 11,
                      padding: '4px 9px',
                      background: w.tier === 'rare' ? '#fff3cf' : 'var(--chip-bg)',
                      color: w.tier === 'rare' ? '#b87600' : 'var(--violet)',
                    }}
                  >
                    {w.tier === 'rare' ? '✨ ' : ''}{w.title}
                  </span>
                ))}
              </div>
            )}

            <button
              className="fq-cta coral"
              disabled={!canSpin}
              onClick={() => void onSpin()}
              style={{ width: '100%', marginTop: 12, opacity: canSpin ? 1 : 0.55 }}
            >
              {spinning ? t('wish.spinning') : available < wishCost ? t('reward.notEnough') : t('wish.spinBtn', { cost: wishCost })}
            </button>
          </>
        )}
      </div>

      {/* 奖励列表 */}
      {rewards.length === 0 ? (
        <div className="fq-card" style={{ marginTop: 14, color: 'var(--muted)', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span>{t('reward.emptyList')}</span>
          {onOpenSettings && (
            <button className="fq-btn" style={{ padding: '5px 10px', fontSize: 12 }} onClick={onOpenSettings}>
              {t('nav.goSettings')}
            </button>
          )}
        </div>
      ) : (
        rewards.map((r) => {
          const affordable = available >= r.cost
          return (
            <div key={r.id} className="fq-card" style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{r.title}</div>
                <div style={{ fontSize: 12, color: 'var(--violet)', fontWeight: 700 }}>{t('reward.cost', { n: r.cost })}</div>
              </div>
              <button
                className="fq-btn"
                disabled={!affordable}
                onClick={() => void onRedeem(r)}
                style={{ opacity: affordable ? 1 : 0.5 }}
              >
                {affordable ? t('reward.redeem') : t('reward.notEnough')}
              </button>
            </div>
          )
        })
      )}

      {/* 兑换记录 */}
      <div className="fq-card-title" style={{ marginTop: 22, fontSize: 15 }}>{t('reward.history')}</div>
      {history.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 8 }}>{t('reward.noHistory')}</div>
      ) : (
        history.map((h) => (
          <div key={h.id} className="fq-card" style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, gap: 8 }}>
            <span>{redemptionTitle(h, t)}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span style={{ color: 'var(--muted)' }}>{t('reward.cost', { n: h.cost })} · {t(`reward.status.${h.status}`)}</span>
              {/* 愿望扭蛋孩子端绝不显示撤销按钮，防止抽到普通愿望后反悔重刷 */}
              {h.status === 'pending' && h.kind === 'reward' && (
                <button className="fq-btn" onClick={async () => { await cancelRedemption(h.id!); await refresh() }}>{t('reward.revoke')}</button>
              )}
            </span>
          </div>
        ))
      )}

      {/* 扭蛋揭晓弹窗：挂到 body 避开外层 .fq-rise 包含块 */}
      {wonWish && createPortal(
        <div
          onClick={() => setWonWish(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 50,
            background: 'rgba(51,40,90,0.55)', backdropFilter: 'blur(6px)',
            display: 'grid', placeItems: 'center', padding: 20,
          }}
        >
          <div
            className="fq-card fq-rise"
            onClick={(e) => e.stopPropagation()}
            style={{
              textAlign: 'center', padding: 24, maxWidth: 320, width: '100%',
              border: wonWish.tier === 'rare' ? '2px solid #ffb400' : '2px solid var(--violet)',
              background: wonWish.tier === 'rare' ? 'linear-gradient(160deg, #fff9e6, #fff)' : '#fff',
            }}
          >
            <div style={{ fontSize: 44 }}>{wonWish.tier === 'rare' ? '🌟' : '🎁'}</div>
            <div style={{ fontSize: 16, fontWeight: 800, marginTop: 8, color: wonWish.tier === 'rare' ? '#c97a00' : 'var(--violet)' }}>
              {wonWish.tier === 'rare' ? t('wish.gotRare') : t('wish.gotCommon')}
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10, color: 'var(--ink)' }}>{wonWish.title}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>{t('wish.gotHint')}</div>
            <button className="fq-cta" style={{ marginTop: 18, width: '100%' }} onClick={() => setWonWish(null)}>
              {t('wish.close')}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
