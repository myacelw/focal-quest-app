import { useEffect, useState } from 'react'
import { toDateStr } from '../data/date-utils'
import { playSfx } from '../training/sfx'
import { useT } from '../i18n'
import { CHEST_BONUS_POINTS, CHEST_BONUS_XP, QUEST_XP, WEEKLY_CHEST_STARS, type DailyQuestDef } from './quest-engine'
import { claimDailyQuest, claimWeeklyChest, getQuestBoardState, type QuestBoardState } from './quest-service'

function questLabel(def: DailyQuestDef, t: (k: string, p?: Record<string, string | number>) => string): string {
  if (def.type === 'skin' && def.skinId) {
    return t('quest.item.skin', { skin: t(`skin.${def.skinId}`) })
  }
  return t(`quest.item.${def.type}`)
}

export function QuestBoardCard({ onRewardChanged }: { onRewardChanged?: () => void }) {
  const t = useT()
  const [board, setBoard] = useState<QuestBoardState | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  async function refresh() {
    setBoard(await getQuestBoardState(toDateStr(new Date())))
  }
  useEffect(() => { void refresh() }, [])

  if (!board) return null

  const pct = Math.min(100, Math.round((board.weekStars / WEEKLY_CHEST_STARS) * 100))
  const canOpenChest = board.weekStars >= WEEKLY_CHEST_STARS && !board.chestClaimed

  async function onClaimQuest(idx: number) {
    if (!board) return
    const res = await claimDailyQuest(board.todayStr, idx)
    if (res.claimed) {
      playSfx(res.crowned ? 'shiny' : 'badge')
      setToast(t('quest.claimedToast', { xp: QUEST_XP }))
      await refresh()
      onRewardChanged?.()
    }
  }

  async function onOpenChest() {
    if (!board || !canOpenChest) return
    const res = await claimWeeklyChest(board.weekKey)
    if (res.claimed) {
      playSfx('shiny')
      setToast(t('quest.chestOpenedToast', { pts: CHEST_BONUS_POINTS, xp: CHEST_BONUS_XP }))
      await refresh()
      onRewardChanged?.()
    }
  }

  return (
    <div
      className="fq-card fq-rise"
      style={{
        width: '100%',
        textAlign: 'left',
        animationDelay: '0.15s',
        border: '1.5px solid #d9f2ee',
        background: 'linear-gradient(155deg, #f3fcfb, #fff 60%, #fffbe8)',
        padding: 14,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink)' }}>{t('quest.title')}</span>
        <span className="fq-chip" style={{ fontSize: 11, padding: '3px 9px', background: '#fff7d6', color: '#b87600' }}>
          ⭐ {board.weekStars}/{WEEKLY_CHEST_STARS}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {board.items.map(({ def, done, claimed }) => (
          <div
            key={def.index}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '7px 10px',
              borderRadius: 12,
              background: claimed ? 'rgba(78,205,196,0.12)' : '#fff',
              border: '1px solid var(--line)',
              fontSize: 13,
            }}
          >
            <span style={{ fontWeight: 600, color: claimed ? 'var(--muted)' : 'var(--ink)', textDecoration: claimed ? 'line-through' : 'none' }}>
              {claimed ? '✅ ' : done ? '🌟 ' : '▫️ '}
              {questLabel(def, t)}
            </span>
            {claimed ? (
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--mint)' }}>{t('quest.done')}</span>
            ) : done ? (
              <button
                className="fq-cta"
                style={{ padding: '4px 10px', fontSize: 12, borderRadius: 10 }}
                onClick={() => void onClaimQuest(def.index)}
              >
                {t('quest.claimStar')}
              </button>
            ) : (
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{t('quest.todoReward')}</span>
            )}
          </div>
        ))}
      </div>

      {/* 周宝箱进度 */}
      <div style={{ marginTop: 10 }}>
        <div className="fq-bar" style={{ height: 7 }}>
          <i style={{ width: `${pct}%`, background: 'linear-gradient(90deg, #ffd93d, #4ecdc4)' }} />
        </div>
        {canOpenChest ? (
          <button
            className="fq-cta coral"
            style={{ width: '100%', marginTop: 10, padding: '10px 14px', fontSize: 14 }}
            onClick={() => void onOpenChest()}
          >
            {t('quest.openChestBtn', { pts: CHEST_BONUS_POINTS, xp: CHEST_BONUS_XP })}
          </button>
        ) : (
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
            {board.chestClaimed
              ? t('quest.chestDone')
              : t('quest.chestHint', { need: Math.max(0, WEEKLY_CHEST_STARS - board.weekStars), pts: CHEST_BONUS_POINTS })}
          </div>
        )}
        <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 6, lineHeight: 1.35 }}>
          {t('quest.chestNote')}
        </div>
      </div>

      {toast && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--violet)', marginTop: 6 }}>{toast}</div>}
    </div>
  )
}
