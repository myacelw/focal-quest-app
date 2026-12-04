import { useT } from '../i18n'
import type { CompanionEquip, CompanionPetDef } from './companion-defs'
import { CompanionAvatar } from './CompanionAvatar'

export type PetReactionKind = 'idle' | 'correct' | 'combo' | 'wrong'

export interface PetReaction {
  kind: PetReactionKind
  key: number
}

const GOOD_KEYS = ['train.pet.good1', 'train.pet.good2', 'train.pet.good3'] as const
const GOOD_BOND_KEYS = ['train.pet.good1', 'train.pet.good2', 'train.pet.good3', 'train.pet.bond1', 'train.pet.bond2'] as const
const COMBO_KEYS = ['train.pet.combo1', 'train.pet.combo2'] as const
const COMBO_BOND_KEYS = ['train.pet.combo1', 'train.pet.combo2', 'train.pet.bond1', 'train.pet.bond2'] as const
const OOPS_KEYS = ['train.pet.oops1', 'train.pet.oops2', 'train.pet.oops3'] as const

/** 按反应类型、序号与伙伴等级轮换提示气泡文案 key；Lv.7+ 解锁额外亲密加油语 */
export function pickPetBubbleKey(kind: PetReactionKind, key: number, level = 1): string | null {
  if (kind === 'idle') return null
  const idx = Math.abs(key)
  if (kind === 'combo') {
    const pool = level >= 7 ? COMBO_BOND_KEYS : COMBO_KEYS
    return pool[idx % pool.length]
  }
  if (kind === 'correct') {
    const pool = level >= 7 ? GOOD_BOND_KEYS : GOOD_KEYS
    return pool[idx % pool.length]
  }
  return OOPS_KEYS[idx % OOPS_KEYS.length]
}

export function TrainingCompanionBuddy({
  pet,
  equip,
  reaction,
  level = 1,
  size = 98,
  compact = false,
}: {
  pet: CompanionPetDef
  equip: CompanionEquip
  reaction: PetReaction
  level?: number
  size?: number
  compact?: boolean
}) {
  const t = useT()
  const bubbleKey = pickPetBubbleKey(reaction.kind, reaction.key, level)
  const isWrong = reaction.kind === 'wrong'

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        overflow: 'visible',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      {bubbleKey && (
        <div
          key={`b-${reaction.key}`}
          className="fzp-pet-bubble"
          style={{
            position: 'absolute',
            bottom: '96%',
            left: '50%',
            zIndex: 6,
            whiteSpace: 'nowrap',
            padding: compact ? '2px 7px' : '3px 10px',
            borderRadius: 999,
            fontSize: compact ? 11 : 12,
            fontWeight: 800,
            background: isWrong ? '#fff5eb' : 'linear-gradient(135deg, #fff5fa, #fff9db)',
            color: isWrong ? '#b85c00' : 'var(--violet)',
            border: isWrong ? '1.5px solid #ffd19c' : '1.5px solid #ffd859',
            boxShadow: '0 4px 10px -4px rgba(108,75,240,0.28)',
          }}
        >
          {compact ? (isWrong ? '💪' : reaction.kind === 'combo' ? '🎉' : '✨') : t(bubbleKey)}
        </div>
      )}

      {reaction.kind === 'correct' && (
        <div key={`vfx-${reaction.key}`} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5 }}>
          <span className="fzp-pet-vfx" style={{ position: 'absolute', top: '-4%', left: '-6%', fontSize: compact ? 14 : 18 }}>✨</span>
          <span className="fzp-pet-vfx" style={{ position: 'absolute', top: '-6%', right: '-6%', fontSize: compact ? 14 : 18, animationDelay: '0.06s' }}>💖</span>
        </div>
      )}

      {reaction.kind === 'combo' && (
        <div key={`vfx-${reaction.key}`} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5 }}>
          <span className="fzp-pet-vfx" style={{ position: 'absolute', top: '-4%', left: '-10%', fontSize: compact ? 14 : 18 }}>🌟</span>
          <span className="fzp-pet-vfx" style={{ position: 'absolute', top: '-14%', left: '42%', fontSize: compact ? 14 : 18, animationDelay: '0.05s' }}>🎉</span>
          <span className="fzp-pet-vfx" style={{ position: 'absolute', top: '-4%', right: '-10%', fontSize: compact ? 14 : 18, animationDelay: '0.09s' }}>✨</span>
        </div>
      )}

      {reaction.kind === 'wrong' && (
        <div key={`vfx-${reaction.key}`} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5 }}>
          <span className="fzp-pet-vfx" style={{ position: 'absolute', top: '4%', right: '-6%', fontSize: compact ? 13 : 16 }}>💦</span>
        </div>
      )}

      <div
        key={reaction.kind === 'idle' ? 'idle' : `rig-${reaction.key}`}
        className={`fzp-pet-rig fzp-pet-${reaction.kind}`}
      >
        <CompanionAvatar
          pet={pet}
          hatId={equip.hat}
          faceId={equip.face}
          bodyId={equip.body}
          auraId={equip.aura}
          level={level}
          size={size}
          compact={compact}
        />
      </div>
    </div>
  )
}
