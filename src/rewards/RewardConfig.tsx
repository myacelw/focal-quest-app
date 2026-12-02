import { useEffect, useState } from 'react'
import type { RewardRow, RedemptionRow, WishRow } from '../data/db'
import { listRewards, addReward, deactivateReward, listPending, fulfillRedemption, cancelRedemption, getOverspend } from './rewards-service'
import { listWishes, addWish, deactivateWish, seedDefaultWishes } from './wish-service'
import { DEFAULT_WISH_PRESETS, readWishCost, writeWishCost, type WishTier } from './wish-gacha'
import { useT } from '../i18n'

export function RewardConfig() {
  const t = useT()
  const [rewards, setRewards] = useState<RewardRow[]>([])
  const [pending, setPending] = useState<RedemptionRow[]>([])
  const [wishes, setWishes] = useState<WishRow[]>([])
  const [title, setTitle] = useState('')
  const [cost, setCost] = useState('')
  const [wishCost, setWishCost] = useState(() => String(readWishCost()))
  const [wishCostSaved, setWishCostSaved] = useState(false)
  const [wishTitle, setWishTitle] = useState('')
  const [wishTier, setWishTier] = useState<WishTier>('common')
  const [over, setOver] = useState(0)

  async function refresh() {
    setRewards(await listRewards())
    setPending(await listPending())
    setWishes(await listWishes())
    // 多设备并发兑换会让消耗超过累计积分，availablePoints 会把它夹到 0、家长看不见
    setOver(await getOverspend())
  }
  useEffect(() => { void refresh() }, [])

  async function onAdd() {
    const c = Number(cost)
    if (!title.trim() || !Number.isFinite(c) || c <= 0) return
    await addReward(title.trim(), Math.floor(c))
    setTitle(''); setCost('')
    await refresh()
  }

  function onSaveWishCost() {
    const saved = writeWishCost(Number(wishCost))
    setWishCost(String(saved))
    setWishCostSaved(true)
    setTimeout(() => setWishCostSaved(false), 1500)
  }

  async function onAddWish() {
    if (!wishTitle.trim()) return
    await addWish(wishTitle.trim(), wishTier)
    setWishTitle('')
    await refresh()
  }

  async function onSeedWishes() {
    await seedDefaultWishes(DEFAULT_WISH_PRESETS.map((p) => ({ title: t(p.titleKey), tier: p.tier })))
    await refresh()
  }

  return (
    <>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 12px' }}>{t('reward.configHint')}</p>

      {/* 添加表单 */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('reward.addTitle')} style={{ flex: '1 1 160px', padding: '8px 10px', borderRadius: 10, border: '1.5px solid var(--line)' }} />
        <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="numeric" placeholder={t('reward.addCost')} style={{ width: 96, padding: '8px 10px', borderRadius: 10, border: '1.5px solid var(--line)' }} />
        <button className="fq-btn" onClick={() => void onAdd()}>{t('reward.add')}</button>
      </div>

      {/* 现有奖励 */}
      {rewards.map((r) => (
        <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 13 }}>
          <span>{r.title} · {t('reward.cost', { n: r.cost })}</span>
          <button className="fq-btn" onClick={async () => { if (!window.confirm(t('reward.deleteConfirm', { title: r.title }))) return; await deactivateReward(r.id!); await refresh() }}>{t('reward.delete')}</button>
        </div>
      ))}

      {/* 待确认兑换 */}
      <div className="fq-card-title" style={{ marginTop: 18 }}>
        {t('reward.pendingTitle')}{pending.length > 0 ? ` (${pending.length})` : ''}
      </div>
      {pending.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>{t('reward.noPending')}</p>
      ) : (
        pending.map((p) => (
          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 13, gap: 8 }}>
            <span>{p.title} · {t('reward.cost', { n: p.cost })}</span>
            <span style={{ display: 'inline-flex', gap: 6 }}>
              <button className="fq-btn" onClick={async () => { await fulfillRedemption(p.id!); await refresh() }}>{t('reward.fulfill')}</button>
              <button className="fq-btn" onClick={async () => { await cancelRedemption(p.id!); await refresh() }}>{t('reward.cancelBtn')}</button>
            </span>
          </div>
        ))
      )}

      {over > 0 && (
        <p style={{ fontSize: 12, color: '#e8590c', marginTop: 12, lineHeight: 1.6 }}>
          {t('reward.overspend', { n: over })}
        </p>
      )}

      {/* 愿望扭蛋机奖池设置 */}
      <div className="fq-card-title" style={{ marginTop: 22 }}>{t('wish.configTitle')}</div>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 10px', lineHeight: 1.5 }}>{t('wish.configHint')}</p>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{t('wish.costLabel')}</span>
        <input
          value={wishCost}
          onChange={(e) => setWishCost(e.target.value)}
          inputMode="numeric"
          style={{ width: 92, padding: '7px 10px', borderRadius: 10, border: '1.5px solid var(--line)' }}
        />
        <button className="fq-btn" onClick={onSaveWishCost}>
          {wishCostSaved ? t('wish.costSaved') : t('wish.saveCost')}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          value={wishTitle}
          onChange={(e) => setWishTitle(e.target.value)}
          placeholder={t('wish.addTitle')}
          style={{ flex: '1 1 160px', padding: '8px 10px', borderRadius: 10, border: '1.5px solid var(--line)' }}
        />
        <div className="fq-seg" style={{ padding: 3 }}>
          <button
            type="button"
            className={wishTier === 'common' ? 'on' : ''}
            onClick={() => setWishTier('common')}
            style={{ padding: '5px 10px', fontSize: 12 }}
          >
            {t('wish.tier.common')}
          </button>
          <button
            type="button"
            className={wishTier === 'rare' ? 'on' : ''}
            onClick={() => setWishTier('rare')}
            style={{ padding: '5px 10px', fontSize: 12 }}
          >
            {t('wish.tier.rare')}
          </button>
        </div>
        <button className="fq-btn" onClick={() => void onAddWish()}>{t('reward.add')}</button>
      </div>

      {wishes.length === 0 ? (
        <button className="fq-btn" style={{ marginTop: 10, fontSize: 13 }} onClick={() => void onSeedWishes()}>
          {t('wish.seedBtn')}
        </button>
      ) : (
        wishes.map((w) => (
          <div key={w.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 13, gap: 8 }}>
            <span>
              <span
                className="fq-chip"
                style={{
                  fontSize: 11,
                  padding: '2px 8px',
                  marginRight: 6,
                  background: w.tier === 'rare' ? '#fff4d6' : 'var(--chip-bg)',
                  color: w.tier === 'rare' ? '#b87600' : 'var(--violet)',
                }}
              >
                {t(`wish.tier.${w.tier}`)}
              </span>
              {w.title}
            </span>
            <button
              className="fq-btn"
              onClick={async () => {
                if (!window.confirm(t('wish.deleteConfirm', { title: w.title }))) return
                await deactivateWish(w.id!)
                await refresh()
              }}
            >
              {t('reward.delete')}
            </button>
          </div>
        ))
      )}
    </>
  )
}
