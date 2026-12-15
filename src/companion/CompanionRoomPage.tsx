import { useEffect, useState } from 'react'
import { asset } from '../data/asset'
import { db, type CompanionRow } from '../data/db'
import { toDateStr } from '../data/date-utils'
import { getAvailablePoints } from '../rewards/rewards-service'
import { playSfx } from '../training/sfx'
import { syncBadges } from '../badges/badge-service'
import { useT } from '../i18n'
import { COMPANION_ITEMS, COMPANION_PETS, type CompanionEquip, type ItemSlot } from './companion-defs'
import { MAX_LEVEL, SNACK_COST, XP_ON_SNACK, isCrownedXp, levelVisuals, xpProgress } from './companion-math'
import {
  buyCompanionItem, feedDailySnack, getActiveCompanion, setActiveCompanionId, writeEquip,
  type ActiveCompanionState,
} from './companion-service'
import { CompanionAvatar } from './CompanionAvatar'

function roomStyle(roomId: string): { image: string; border: string; dark: boolean } {
  switch (roomId) {
    case 'room-starlight':
      return { image: asset('/companion/rooms/room-starlight.webp'), border: '#8b6cff', dark: true }
    case 'room-treehouse':
      return { image: asset('/companion/rooms/room-treehouse.webp'), border: '#66bb6a', dark: false }
    case 'room-coral':
      return { image: asset('/companion/rooms/room-coral.webp'), border: '#4ecdc4', dark: false }
    case 'room-christmas':
      return { image: asset('/companion/rooms/room-christmas.webp'), border: '#ff6b6b', dark: false }
    default:
      return { image: asset('/companion/rooms/room-candy.webp'), border: '#d8ccf3', dark: false }
  }
}

export function CompanionRoomPage({ onBack, onStartTrain }: { onBack: () => void; onStartTrain?: () => void }) {
  const t = useT()
  const [state, setState] = useState<ActiveCompanionState | undefined>(undefined)
  const [available, setAvailable] = useState(0)
  const [compMap, setCompMap] = useState<Map<string, CompanionRow>>(new Map())
  const [tab, setTab] = useState<'pick' | 'shop' | 'crown'>('pick')
  const [msg, setMsg] = useState<string | null>(null)
  const [previewLevel, setPreviewLevel] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const today = toDateStr(new Date())
    const [active, av, comps] = await Promise.all([
      getActiveCompanion(today),
      getAvailablePoints(),
      db.companions.toArray(),
    ])
    setState(active)
    setAvailable(av)
    setCompMap(new Map(comps.map((c) => [c.monsterId, c])))
  }

  useEffect(() => { void refresh() }, [])

  if (state === undefined) return <div className="fq-page">{t('home.loading')}</div>

  const rs = roomStyle(state.equip.room)
  const darkRoom = rs.dark
  const stageScrim = darkRoom
    ? 'linear-gradient(180deg, rgba(16,12,40,0.12) 0%, rgba(16,12,40,0.68) 100%)'
    : 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.80) 100%)'
  const crownedList = COMPANION_PETS.filter((p) => {
    const c = compMap.get(p.id)
    return c !== undefined && (c.crownedAt !== undefined || isCrownedXp(c.xp))
  })

  async function onFeed() {
    if (busy || !state || state.fedToday || available < SNACK_COST) return
    setBusy(true)
    try {
      const res = await feedDailySnack(state.monsterId, toDateStr(new Date()))
      if (res.ok) {
        playSfx(res.xp.justCrowned ? 'shiny' : res.xp.justLeveledUp ? 'badge' : 'egg')
        if (res.xp.justCrowned) void syncBadges(Date.now())
        setMsg(res.xp.justCrowned ? t('comp.crownedToast') : t('comp.fedToast', { xp: XP_ON_SNACK }))
        await refresh()
      }
    } finally {
      setBusy(false)
    }
  }

  async function onBuy(itemId: string) {
    if (busy) return
    setBusy(true)
    try {
      const res = await buyCompanionItem(itemId)
      if (res.ok) {
        playSfx('badge')
        setMsg(null)
        equipItem(itemId)
        await refresh()
      } else {
        setMsg(res.reason === 'no-points' ? t('reward.notEnough') : t('comp.alreadyOwned'))
      }
    } finally {
      setBusy(false)
    }
  }

  function equipItem(itemId: string) {
    if (!state) return
    const def = COMPANION_ITEMS.find((x) => x.id === itemId)
    if (!def) return
    const next: CompanionEquip = { ...state.equip }
    if (def.slot === 'room') {
      next.room = itemId
    } else if (def.slot === 'hat') {
      next.hat = next.hat === itemId ? undefined : itemId
    } else if (def.slot === 'face') {
      next.face = next.face === itemId ? undefined : itemId
    } else if (def.slot === 'body') {
      next.body = next.body === itemId ? undefined : itemId
    } else if (def.slot === 'aura') {
      next.aura = next.aura === itemId ? undefined : itemId
    }
    writeEquip(next)
    void refresh()
  }

  const displayLevel = previewLevel ?? state.progress.level
  const displayStage = levelVisuals(displayLevel).stage
  const displayPct = previewLevel !== null ? 100 : state.progress.pct

  return (
    <div className="fq-page fq-rise">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="fq-btn" onClick={onBack} style={{ padding: '6px 12px', fontSize: 13 }}>{t('privacy.back')}</button>
          <h2 className="fq-h2">{t('comp.roomTitle')}</h2>
        </div>
        <span className="fq-chip">💎 {available}</span>
      </div>

      {/* 伙伴小屋主舞台 */}
      <div
        className="fq-card"
        style={{
          marginTop: 14,
          textAlign: 'center',
          padding: '32px 18px 18px',
          backgroundColor: darkRoom ? '#1f1942' : '#fff',
          backgroundImage: `${stageScrim}, url(${rs.image})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          border: `2px solid ${rs.border}`,
          color: darkRoom ? '#fff' : 'var(--ink)',
          textShadow: darkRoom ? '0 1px 4px rgba(0,0,0,0.6)' : '0 1px 2px rgba(255,255,255,0.8)',
        }}
      >
        <div style={{ marginTop: 16 }}>
          <CompanionAvatar
            pet={state.pet}
            hatId={state.equip.hat}
            faceId={state.equip.face}
            bodyId={state.equip.body}
            auraId={state.equip.aura}
            level={displayLevel}
            size={156}
            interactive
          />
        </div>
        <div style={{ fontSize: 18, fontWeight: 800, marginTop: 14 }}>
          {t(state.pet.nameKey)}
          {state.progress.crowned && <span> 👑</span>}
        </div>
        <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4, fontWeight: 700 }}>
          {t(`comp.stage.${displayStage}`)}
          {' · '}
          {previewLevel !== null
            ? `Lv.${previewLevel}`
            : state.progress.crowned
              ? t('comp.levelMax', { lv: MAX_LEVEL })
              : t('comp.levelProgress', {
                  lv: state.progress.level,
                  cur: state.progress.currentInLevel,
                  need: state.progress.needInLevel,
                })}
        </div>
        <div className="fq-bar" style={{ marginTop: 8, background: darkRoom ? 'rgba(255,255,255,0.22)' : 'var(--line)' }}>
          <i style={{ width: `${displayPct}%` }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          {[
            { lv: null as number | null, label: t('comp.previewNow', { lv: state.progress.level }) },
            { lv: 5, label: t('comp.previewLv5') },
            { lv: 10, label: t('comp.previewLv10') },
          ].map((opt) => {
            const on = previewLevel === opt.lv
            return (
              <button
                key={String(opt.lv)}
                onClick={() => setPreviewLevel(opt.lv)}
                style={{
                  padding: '3px 10px',
                  fontSize: 11,
                  fontWeight: 700,
                  borderRadius: 999,
                  border: on ? '1.5px solid var(--violet)' : '1px solid rgba(108,75,240,0.25)',
                  background: on ? 'var(--violet)' : 'rgba(255,255,255,0.88)',
                  color: on ? '#fff' : 'var(--violet)',
                  cursor: 'pointer',
                  textShadow: 'none',
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        <button
          className="fq-cta coral"
          disabled={busy || state.fedToday || available < SNACK_COST}
          onClick={() => void onFeed()}
          style={{ width: '100%', marginTop: 14, opacity: busy || state.fedToday || available < SNACK_COST ? 0.6 : 1 }}
        >
          {state.fedToday
            ? t('comp.fedTodayBtn')
            : t('comp.feedBtn', { cost: SNACK_COST, xp: XP_ON_SNACK })}
        </button>
        {onStartTrain && (
          <button
            className="fq-btn"
            onClick={onStartTrain}
            style={{ width: '100%', marginTop: 8, fontSize: 13 }}
          >
            {t('comp.goTrain')}
          </button>
        )}
        {msg && <div style={{ fontSize: 12, fontWeight: 700, marginTop: 8, color: darkRoom ? '#ffd93d' : 'var(--violet)' }}>{msg}</div>}
      </div>

      {/* 三标签切换 */}
      <div className="fq-seg" style={{ marginTop: 14, width: '100%', display: 'flex' }}>
        <button className={tab === 'pick' ? 'on' : ''} style={{ flex: 1, padding: '7px 8px', fontSize: 13 }} onClick={() => { setPreviewLevel(null); setTab('pick') }}>
          {t('comp.tab.pick')}
        </button>
        <button className={tab === 'shop' ? 'on' : ''} style={{ flex: 1, padding: '7px 8px', fontSize: 13 }} onClick={() => { setPreviewLevel(null); setTab('shop') }}>
          {t('comp.tab.shop')}
        </button>
        <button className={tab === 'crown' ? 'on' : ''} style={{ flex: 1, padding: '7px 8px', fontSize: 13 }} onClick={() => { setPreviewLevel(null); setTab('crown') }}>
          {t('comp.tab.crown', { n: crownedList.length })}
        </button>
      </div>

      {tab === 'pick' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 10, marginTop: 14 }}>
          {COMPANION_PETS.map((p) => {
            const c = compMap.get(p.id)
            const prog = xpProgress(c?.xp ?? 0)
            const stage = levelVisuals(prog.level).stage
            const stageIcon = stage === 3 ? '👑' : stage === 2 ? '🪽' : '🌱'
            const isActive = p.id === state.monsterId
            return (
              <button
                key={p.id}
                onClick={() => { setMsg(null); setPreviewLevel(null); setActiveCompanionId(p.id); void refresh() }}
                className="fq-card"
                style={{
                  padding: '10px 6px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  border: isActive ? '2px solid var(--violet)' : '1px solid var(--line)',
                  background: isActive ? '#f5f0ff' : '#fff',
                }}
              >
                <div style={{ width: 72, height: 72, margin: '0 auto', position: 'relative' }}>
                  <img
                    src={asset(p.image)}
                    alt=""
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                  />
                  {prog.crowned && <span style={{ position: 'absolute', top: -4, left: -4, fontSize: 13 }}>👑</span>}
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t(p.nameKey)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--violet)', fontWeight: 700 }}>{stageIcon} Lv.{prog.level}</div>
              </button>
            )
          })}
        </div>
      )}

      {tab === 'shop' && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--violet)', background: '#f5f0ff', padding: '8px 12px', borderRadius: 12, fontWeight: 600 }}>
            {t('comp.stackHint')}
          </div>
          {(['hat', 'face', 'body', 'aura', 'room'] as ItemSlot[]).map((slot) => (
            <div key={slot} className="fq-card">
              <div className="fq-card-title">{t(`comp.slot.${slot}`)}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {COMPANION_ITEMS.filter((it) => it.slot === slot && (!it.giftOnly || state.ownedItems.has(it.id))).map((it) => {
                  const owned = state.ownedItems.has(it.id)
                  const equipped =
                    (slot === 'hat' && state.equip.hat === it.id)
                    || (slot === 'face' && state.equip.face === it.id)
                    || (slot === 'body' && state.equip.body === it.id)
                    || (slot === 'aura' && state.equip.aura === it.id)
                    || (slot === 'room' && state.equip.room === it.id)
                  const canBuy = available >= it.cost
                  return (
                    <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        {slot === 'room' && it.image ? (
                          <img src={asset(it.image)} alt="" style={{ width: 46, height: 26, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--line)', flexShrink: 0 }} />
                        ) : it.image ? (
                          <img src={asset(it.image)} alt="" style={{ width: 32, height: 32, objectFit: 'contain', flexShrink: 0 }} />
                        ) : (
                          <span style={{ width: 32, textAlign: 'center', fontSize: 18, flexShrink: 0 }}>{it.icon}</span>
                        )}
                        <span>
                          {t(it.nameKey)}
                          {!owned && <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 6 }}>{t('reward.cost', { n: it.cost })}</span>}
                        </span>
                      </div>
                      {owned ? (
                        <button
                          className="fq-btn"
                          style={{
                            padding: '5px 12px',
                            fontSize: 12,
                            background: equipped ? 'var(--violet)' : '#fff',
                            color: equipped ? '#fff' : 'var(--violet)',
                          }}
                          onClick={() => equipItem(it.id)}
                        >
                          {equipped
                            ? (slot === 'room' ? t('comp.inUse') : t('comp.unequip'))
                            : (slot === 'room' ? t('comp.useRoom') : t('comp.equip'))}
                        </button>
                      ) : (
                        <button
                          className="fq-btn"
                          disabled={!canBuy || busy}
                          style={{ padding: '5px 12px', fontSize: 12, opacity: canBuy && !busy ? 1 : 0.5 }}
                          onClick={() => void onBuy(it.id)}
                        >
                          {canBuy ? t('comp.buy') : t('reward.notEnough')}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'crown' && (
        <div className="fq-card" style={{ marginTop: 14 }}>
          {crownedList.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>{t('comp.noCrowned')}</p>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {crownedList.map((p) => (
                <div key={p.id} style={{ width: 88, textAlign: 'center', padding: 8, borderRadius: 14, border: '1.5px solid #ffd93d', background: '#fffbe8' }}>
                  <div style={{ width: 56, height: 56, margin: '0 auto' }}>
                    <img src={asset(p.image)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 700, marginTop: 4 }}>👑 {t(p.nameKey)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
