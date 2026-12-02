import { useEffect, useState } from 'react'
import { db, type CompanionRow, type MonsterRow } from '../data/db'
import { toDateStr } from '../data/date-utils'
import { baseIdOf, getMonsterDef, isShinyId, MONSTER_DEFS } from '../dex/monster-defs'
import { MonsterImage } from '../dex/MonsterImage'
import { getAvailablePoints } from '../rewards/rewards-service'
import { playSfx } from '../training/sfx'
import { syncBadges } from '../badges/badge-service'
import { useT } from '../i18n'
import { COMPANION_ITEMS, type CompanionEquip, type ItemSlot } from './companion-defs'
import { MAX_LEVEL, SNACK_COST, XP_ON_SNACK, isCrownedXp, xpProgress } from './companion-math'
import {
  buyCompanionItem, feedDailySnack, getActiveCompanion, setActiveCompanionId, writeEquip,
  type ActiveCompanionState,
} from './companion-service'
import { CompanionAvatar } from './CompanionAvatar'

function roomStyle(roomId: string): { bg: string; border: string; deco: string } {
  switch (roomId) {
    case 'room-starlight':
      return { bg: 'linear-gradient(160deg, #1f1942 0%, #3a2b7a 60%, #5b45a8 100%)', border: '#8b6cff', deco: '🌙✨⭐' }
    case 'room-treehouse':
      return { bg: 'linear-gradient(160deg, #e7f7e4 0%, #ffffff 55%, #f5efe0 100%)', border: '#66bb6a', deco: '🌳🍃🦋' }
    case 'room-coral':
      return { bg: 'linear-gradient(160deg, #dff6ff 0%, #ffffff 55%, #e8f1ff 100%)', border: '#4ecdc4', deco: '🪸🐚🫧' }
    case 'room-christmas':
      return { bg: 'linear-gradient(160deg, #fff0ef 0%, #fffaf0 55%, #e8f8ec 100%)', border: '#ff6b6b', deco: '🎄🎁❄️' }
    default:
      return { bg: 'linear-gradient(160deg, #efe9ff 0%, #ffffff 55%, #fff4ec 100%)', border: '#d8ccf3', deco: '🍬🌈✨' }
  }
}

export function CompanionRoomPage({ onBack }: { onBack: () => void }) {
  const t = useT()
  const [state, setState] = useState<ActiveCompanionState | null | undefined>(undefined)
  const [available, setAvailable] = useState(0)
  const [ownedMonsters, setOwnedMonsters] = useState<MonsterRow[]>([])
  const [compMap, setCompMap] = useState<Map<string, CompanionRow>>(new Map())
  const [tab, setTab] = useState<'pick' | 'shop' | 'crown'>('pick')
  const [msg, setMsg] = useState<string | null>(null)

  async function refresh() {
    const today = toDateStr(new Date())
    const [active, av, mons, comps] = await Promise.all([
      getActiveCompanion(today),
      getAvailablePoints(),
      db.monsters.toArray(),
      db.companions.toArray(),
    ])
    setState(active)
    setAvailable(av)
    setOwnedMonsters([...mons].sort((a, b) => b.capturedAt - a.capturedAt))
    setCompMap(new Map(comps.map((c) => [c.monsterId, c])))
  }

  useEffect(() => { void refresh() }, [])

  if (state === undefined) return <div className="fq-page">{t('home.loading')}</div>

  if (state === null) {
    return (
      <div className="fq-page fq-rise">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="fq-btn" onClick={onBack} style={{ padding: '6px 12px', fontSize: 13 }}>{t('privacy.back')}</button>
          <h2 className="fq-h2">{t('comp.roomTitle')}</h2>
        </div>
        <div className="fq-card" style={{ marginTop: 18, textAlign: 'center', padding: 28 }}>
          <div style={{ fontSize: 48 }}>🥚</div>
          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>{t('comp.empty')}</div>
        </div>
      </div>
    )
  }

  const rs = roomStyle(state.equip.room)
  const darkRoom = state.equip.room === 'room-starlight'
  const crownedList = ownedMonsters.filter((m) => {
    const c = compMap.get(m.id)
    return c !== undefined && (c.crownedAt !== undefined || isCrownedXp(c.xp))
  })

  async function onFeed() {
    if (!state || state.fedToday || available < SNACK_COST) return
    const res = await feedDailySnack(state.monsterId, toDateStr(new Date()))
    if (res.ok) {
      playSfx(res.xp.justCrowned ? 'shiny' : res.xp.justLeveledUp ? 'badge' : 'egg')
      if (res.xp.justCrowned) void syncBadges(Date.now())
      setMsg(res.xp.justCrowned ? t('comp.crownedToast') : t('comp.fedToast', { xp: XP_ON_SNACK }))
      await refresh()
    }
  }

  async function onBuy(itemId: string) {
    const res = await buyCompanionItem(itemId)
    if (res.ok) {
      playSfx('badge')
      equipItem(itemId)
      await refresh()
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
    } else if (def.slot === 'aura') {
      next.aura = next.aura === itemId ? undefined : itemId
    }
    writeEquip(next)
    void refresh()
  }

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
          padding: '22px 18px 18px',
          background: rs.bg,
          border: `2px solid ${rs.border}`,
          color: darkRoom ? '#fff' : 'var(--ink)',
        }}
      >
        <div style={{ fontSize: 16, letterSpacing: 4, opacity: 0.9, marginBottom: 8 }}>{rs.deco}</div>
        <CompanionAvatar
          def={state.def}
          shiny={state.shiny}
          hatId={state.equip.hat}
          auraId={state.equip.aura}
          size={108}
          interactive
        />
        <div style={{ fontSize: 18, fontWeight: 800, marginTop: 12 }}>
          {t(state.def.nameKey)}
          {state.shiny && <span style={{ color: '#ffd93d' }}> ✨</span>}
          {state.progress.crowned && <span> 👑</span>}
        </div>
        <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4 }}>
          {state.progress.crowned
            ? t('comp.levelMax', { lv: MAX_LEVEL })
            : t('comp.levelProgress', {
                lv: state.progress.level,
                cur: state.progress.currentInLevel,
                need: state.progress.needInLevel,
              })}
        </div>
        <div className="fq-bar" style={{ marginTop: 8, background: darkRoom ? 'rgba(255,255,255,0.22)' : 'var(--line)' }}>
          <i style={{ width: `${state.progress.pct}%` }} />
        </div>

        <button
          className="fq-cta coral"
          disabled={state.fedToday || available < SNACK_COST}
          onClick={() => void onFeed()}
          style={{ width: '100%', marginTop: 14, opacity: state.fedToday || available < SNACK_COST ? 0.6 : 1 }}
        >
          {state.fedToday
            ? t('comp.fedTodayBtn')
            : t('comp.feedBtn', { cost: SNACK_COST, xp: XP_ON_SNACK })}
        </button>
        {msg && <div style={{ fontSize: 12, fontWeight: 700, marginTop: 8, color: darkRoom ? '#ffd93d' : 'var(--violet)' }}>{msg}</div>}
      </div>

      {/* 三标签切换 */}
      <div className="fq-seg" style={{ marginTop: 14, width: '100%', display: 'flex' }}>
        <button className={tab === 'pick' ? 'on' : ''} style={{ flex: 1, padding: '7px 8px', fontSize: 13 }} onClick={() => setTab('pick')}>
          {t('comp.tab.pick')}
        </button>
        <button className={tab === 'shop' ? 'on' : ''} style={{ flex: 1, padding: '7px 8px', fontSize: 13 }} onClick={() => setTab('shop')}>
          {t('comp.tab.shop')}
        </button>
        <button className={tab === 'crown' ? 'on' : ''} style={{ flex: 1, padding: '7px 8px', fontSize: 13 }} onClick={() => setTab('crown')}>
          {t('comp.tab.crown', { n: crownedList.length })}
        </button>
      </div>

      {tab === 'pick' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: 10, marginTop: 14 }}>
          {ownedMonsters.map((m) => {
            const def = getMonsterDef(baseIdOf(m.id)) ?? MONSTER_DEFS[0]
            const shiny = isShinyId(m.id)
            const c = compMap.get(m.id)
            const prog = xpProgress(c?.xp ?? 0)
            const isActive = m.id === state.monsterId
            return (
              <button
                key={m.id}
                onClick={() => { setActiveCompanionId(m.id); void refresh() }}
                className="fq-card"
                style={{
                  padding: '10px 6px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  border: isActive ? '2px solid var(--violet)' : '1px solid var(--line)',
                  background: isActive ? '#f5f0ff' : '#fff',
                }}
              >
                <div style={{ width: 56, height: 56, margin: '0 auto', position: 'relative' }}>
                  <MonsterImage def={def} shiny={shiny} />
                  {prog.crowned && <span style={{ position: 'absolute', top: -4, left: -4, fontSize: 13 }}>👑</span>}
                  {shiny && <span style={{ position: 'absolute', top: -4, right: -4, fontSize: 12 }}>✨</span>}
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t(def.nameKey)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--violet)', fontWeight: 700 }}>Lv.{prog.level}</div>
              </button>
            )
          })}
        </div>
      )}

      {tab === 'shop' && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(['hat', 'aura', 'room'] as ItemSlot[]).map((slot) => (
            <div key={slot} className="fq-card">
              <div className="fq-card-title">{t(`comp.slot.${slot}`)}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {COMPANION_ITEMS.filter((it) => it.slot === slot && (!it.giftOnly || state.ownedItems.has(it.id))).map((it) => {
                  const owned = state.ownedItems.has(it.id)
                  const equipped =
                    (slot === 'hat' && state.equip.hat === it.id)
                    || (slot === 'aura' && state.equip.aura === it.id)
                    || (slot === 'room' && state.equip.room === it.id)
                  const canBuy = available >= it.cost
                  return (
                    <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>
                        {it.icon} {t(it.nameKey)}
                        {!owned && <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 6 }}>{t('reward.cost', { n: it.cost })}</span>}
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
                          {equipped ? (slot === 'room' ? t('comp.inUse') : t('comp.unequip')) : t('comp.equip')}
                        </button>
                      ) : (
                        <button
                          className="fq-btn"
                          disabled={!canBuy}
                          style={{ padding: '5px 12px', fontSize: 12, opacity: canBuy ? 1 : 0.5 }}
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
              {crownedList.map((m) => {
                const def = getMonsterDef(baseIdOf(m.id)) ?? MONSTER_DEFS[0]
                return (
                  <div key={m.id} style={{ width: 88, textAlign: 'center', padding: 8, borderRadius: 14, border: '1.5px solid #ffd93d', background: '#fffbe8' }}>
                    <div style={{ width: 52, height: 52, margin: '0 auto' }}>
                      <MonsterImage def={def} shiny={isShinyId(m.id)} />
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, marginTop: 4 }}>👑 {t(def.nameKey)}</div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
