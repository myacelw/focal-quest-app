import { useState } from 'react'
import { asset } from '../data/asset'
import type { CompanionPetDef } from './companion-defs'

interface HatPlacement {
  top: number
  left: number
  width: number
}

const HAT_LAYOUT: Record<string, HatPlacement> = {
  'hat-santa': { top: 0, left: 19, width: 62 },
  'hat-crown': { top: 3, left: 32, width: 36 },
  'hat-bow': { top: 6, left: 30, width: 40 },
  'hat-star': { top: 15, left: 54, width: 25 },
  'hat-glasses': { top: 39, left: 28, width: 44 },
  'hat-wizard': { top: -3, left: 20, width: 60 },
}

/** 透明贴纸头饰叠层（按统一 512×512 搭档比例锚点精确对齐） */
function HatOverlay({ hatId, pet }: { hatId?: string; pet: CompanionPetDef }) {
  if (!hatId || !(hatId in HAT_LAYOUT)) return null
  const base = HAT_LAYOUT[hatId]
  const topPct = hatId === 'hat-glasses'
    ? (pet.glassesTopPct ?? base.top)
    : base.top + (pet.crownOffsetPct ?? 0)
  return (
    <img
      src={asset(`/companion/hats/${hatId}.webp`)}
      alt=""
      draggable={false}
      style={{
        position: 'absolute',
        top: `${topPct}%`,
        left: `${base.left}%`,
        width: `${base.width}%`,
        height: 'auto',
        pointerEvents: 'none',
        filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.22))',
      }}
    />
  )
}

function auraHalo(auraId?: string): { background: string; boxShadow: string } | null {
  switch (auraId) {
    case 'aura-stardust':
      return {
        background: 'radial-gradient(circle, rgba(255,217,61,0.42) 0%, rgba(139,108,255,0.22) 55%, transparent 74%)',
        boxShadow: '0 0 22px 2px rgba(255, 217, 61, 0.35)',
      }
    case 'aura-frost':
      return {
        background: 'radial-gradient(circle, rgba(160,235,255,0.46) 0%, rgba(78,205,196,0.22) 55%, transparent 74%)',
        boxShadow: '0 0 22px 2px rgba(130, 224, 255, 0.38)',
      }
    case 'aura-rainbow':
      return {
        background: 'radial-gradient(circle, rgba(255,155,205,0.42) 0%, rgba(255,217,61,0.24) 45%, rgba(130,224,255,0.2) 64%, transparent 76%)',
        boxShadow: '0 0 24px 3px rgba(255, 130, 185, 0.36)',
      }
    case 'aura-flame':
      return {
        background: 'radial-gradient(circle, rgba(255,138,91,0.46) 0%, rgba(255,107,107,0.24) 55%, transparent 74%)',
        boxShadow: '0 0 24px 3px rgba(255, 120, 90, 0.4)',
      }
    default:
      return null
  }
}

export function CompanionAvatar({
  pet,
  hatId,
  auraId,
  size = 112,
  interactive = false,
}: {
  pet: CompanionPetDef
  hatId?: string
  auraId?: string
  size?: number
  interactive?: boolean
}) {
  const [hop, setHop] = useState(false)
  const halo = auraHalo(auraId)

  function triggerHop() {
    if (!interactive) return
    setHop(true)
    setTimeout(() => setHop(false), 320)
  }

  return (
    <div
      onClick={triggerHop}
      style={{
        position: 'relative',
        width: size,
        height: size,
        margin: '0 auto',
        overflow: 'visible',
        cursor: interactive ? 'pointer' : undefined,
        transition: 'transform 0.25s cubic-bezier(0.2, 1.4, 0.4, 1)',
        transform: hop ? 'translateY(-10px) scale(1.06)' : 'none',
        userSelect: 'none',
      }}
    >
      {halo && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: '6%',
            borderRadius: '50%',
            pointerEvents: 'none',
            background: halo.background,
            boxShadow: halo.boxShadow,
          }}
        />
      )}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          bottom: '2%',
          left: '18%',
          width: '64%',
          height: '10%',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse, rgba(45,30,75,0.22), transparent 72%)',
          pointerEvents: 'none',
        }}
      />
      <img
        src={asset(pet.image)}
        alt=""
        draggable={false}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          display: 'block',
          filter: 'drop-shadow(0 4px 10px rgba(40,24,70,0.14))',
        }}
      />
      <HatOverlay hatId={hatId} pet={pet} />
    </div>
  )
}
