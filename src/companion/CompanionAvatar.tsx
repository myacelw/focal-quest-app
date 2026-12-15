import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { asset } from '../data/asset'
import { getCompanionItem, type CompanionPetDef } from './companion-defs'
import { levelVisuals, type LevelVisuals } from './companion-math'

interface AccessoryPlacement {
  top: number
  left: number
  width: number
  anchor: 'crown' | 'eye' | 'chest'
  rotate?: number
  sideAnchor?: boolean
}

const ACCESSORY_LAYOUT: Record<string, AccessoryPlacement> = {
  // 头饰
  'hat-santa': { top: 4.5, left: 22, width: 55, anchor: 'crown', rotate: 19 },
  'hat-crown': { top: 6, left: 34, width: 32, anchor: 'crown' },
  'hat-bow': { top: 8.5, left: 32, width: 36, anchor: 'crown' },
  'hat-star': { top: 18, left: 53, width: 22, anchor: 'crown', rotate: 22, sideAnchor: true },
  'hat-wizard': { top: 1, left: 22, width: 56, anchor: 'crown' },
  // 脸饰
  'hat-glasses': { top: 39, left: 28, width: 44, anchor: 'eye' },
  'face-round': { top: 39, left: 27, width: 46, anchor: 'eye' },
  'face-heart': { top: 39, left: 27, width: 46, anchor: 'eye' },
  // 胸针饰品
  'body-star': { top: 67, left: 41, width: 18, anchor: 'chest' },
  'body-heart': { top: 67, left: 42.5, width: 15, anchor: 'chest' },
  'body-flower': { top: 67, left: 42.5, width: 15, anchor: 'chest' },
  'body-bell': { top: 67, left: 42.5, width: 15, anchor: 'chest' },
}

const SPARKLES: readonly { top: string; left: string; char: string; delay: string }[] = [
  { top: '8%', left: '8%', char: '✨', delay: '0s' },
  { top: '12%', left: '84%', char: '💖', delay: '0.45s' },
  { top: '52%', left: '-6%', char: '⭐', delay: '0.9s' },
  { top: '48%', left: '92%', char: '💫', delay: '1.35s' },
  { top: '-2%', left: '46%', char: '🌟', delay: '1.8s' },
]

/** 透明贴纸装饰叠层（按统一 512×512 搭档头围比例、锚点与旋转角度精确对齐） */
function AccessoryOverlay({ itemId, pet }: { itemId?: string; pet: CompanionPetDef }) {
  if (!itemId || !(itemId in ACCESSORY_LAYOUT)) return null
  const def = getCompanionItem(itemId)
  if (!def?.image) return null
  const base = ACCESSORY_LAYOUT[itemId]
  const scale = pet.headScale ?? 1
  const wPct = base.width * scale
  const baseCx = base.left + base.width / 2
  const cxPct = base.sideAnchor ? 50 + (baseCx - 50) * scale : baseCx
  const leftPct = cxPct - wPct / 2
  const topPct = base.anchor === 'eye'
    ? (pet.glassesTopPct ?? base.top)
    : base.anchor === 'chest'
      ? (pet.chestTopPct ?? base.top)
      : base.top + (pet.crownOffsetPct ?? 0) + (base.sideAnchor ? 0 : base.width * (1 - scale) * 0.25)

  return (
    <img
      src={asset(def.image)}
      alt=""
      draggable={false}
      style={{
        position: 'absolute',
        top: `${topPct}%`,
        left: `${leftPct}%`,
        width: `${wPct}%`,
        height: 'auto',
        transform: base.rotate ? `rotate(${base.rotate}deg)` : undefined,
        transformOrigin: 'center center',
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

function groundRingStyle(ring: LevelVisuals['groundRing']): CSSProperties | null {
  switch (ring) {
    case 'soft':
      return {
        border: '1.5px solid rgba(139, 108, 255, 0.28)',
        background: 'radial-gradient(ellipse, rgba(139,108,255,0.16), transparent 72%)',
      }
    case 'dashed':
      return {
        border: '1.5px dashed rgba(139, 108, 255, 0.48)',
        background: 'radial-gradient(ellipse, rgba(167,139,250,0.20), transparent 74%)',
      }
    case 'star':
      return {
        border: '2px solid rgba(255, 200, 70, 0.58)',
        background: 'radial-gradient(ellipse, rgba(255,220,110,0.28), rgba(139,108,255,0.12) 60%, transparent 78%)',
        boxShadow: '0 0 12px 1px rgba(255, 210, 80, 0.35)',
      }
    case 'royal':
      return {
        border: '2px solid rgba(255, 196, 40, 0.85)',
        background: 'radial-gradient(ellipse, rgba(255,224,102,0.42), rgba(255,155,205,0.18) 62%, transparent 80%)',
        boxShadow: '0 0 16px 3px rgba(255, 205, 64, 0.5)',
      }
    default:
      return null
  }
}

function petGlowFilter(glowTier: LevelVisuals['glowTier']): string {
  if (glowTier >= 3) return 'drop-shadow(0 0 10px rgba(255, 214, 102, 0.58)) drop-shadow(0 4px 10px rgba(40,24,70,0.16))'
  if (glowTier === 2) return 'drop-shadow(0 0 7px rgba(185, 160, 255, 0.45)) drop-shadow(0 4px 10px rgba(40,24,70,0.15))'
  if (glowTier === 1) return 'drop-shadow(0 0 5px rgba(255, 192, 220, 0.35)) drop-shadow(0 4px 10px rgba(40,24,70,0.14))'
  return 'drop-shadow(0 4px 10px rgba(40,24,70,0.14))'
}

export function CompanionAvatar({
  pet,
  hatId,
  faceId,
  bodyId,
  auraId,
  level = 1,
  size = 112,
  interactive = false,
  compact = false,
}: {
  pet: CompanionPetDef
  hatId?: string
  faceId?: string
  bodyId?: string
  auraId?: string
  level?: number
  size?: number
  interactive?: boolean
  compact?: boolean
}) {
  const [hop, setHop] = useState(false)
  const hopTimer = useRef<number | null>(null)
  const halo = auraHalo(auraId)
  const vis = levelVisuals(level)
  const ringCss = groundRingStyle(vis.groundRing)
  const showParticles = size >= 58 ? (compact || size < 72 ? Math.min(2, vis.particleCount) : vis.particleCount) : 0

  useEffect(() => () => {
    if (hopTimer.current !== null) window.clearTimeout(hopTimer.current)
  }, [])

  function triggerHop() {
    if (!interactive) return
    if (hopTimer.current !== null) window.clearTimeout(hopTimer.current)
    setHop(true)
    hopTimer.current = window.setTimeout(() => {
      hopTimer.current = null
      setHop(false)
    }, 320)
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

      {vis.celestialHalo && (
        <img
          src={asset('/companion/evo/evo-halo-s3.webp')}
          alt=""
          draggable={false}
          className="fzp-evo-halo"
          style={{
            position: 'absolute',
            top: '-7%',
            left: '-9%',
            width: '118%',
            height: '118%',
            objectFit: 'contain',
            opacity: 0.92,
          }}
        />
      )}

      {/* 脚底投影 + 等级专属光环台座 */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          bottom: '1%',
          left: '14%',
          width: '72%',
          height: '13%',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse, rgba(45,30,75,0.22), transparent 72%)',
          pointerEvents: 'none',
          ...ringCss,
        }}
      />

      {/* 等级体型缩放层：幼年 Lv.1(0.86) → 成年 Lv.5+(1.00)，羽翼与三槽饰品同频对齐 */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          transform: vis.bodyScale < 1 ? `scale(${vis.bodyScale})` : undefined,
          transformOrigin: 'center bottom',
          transition: 'transform 0.35s cubic-bezier(0.2, 1.2, 0.4, 1)',
        }}
      >
        {vis.wingTier === 1 && (
          <img
            src={asset('/companion/evo/evo-wings-s2.webp')}
            alt=""
            draggable={false}
            className="fzp-evo-wing"
            style={{
              position: 'absolute',
              top: '41%',
              left: '-5%',
              width: '110%',
              height: 'auto',
              filter: 'drop-shadow(0 3px 6px rgba(120,80,140,0.2))',
            }}
          />
        )}
        {vis.wingTier === 2 && (
          <img
            src={asset('/companion/evo/evo-wings-s3.webp')}
            alt=""
            draggable={false}
            className="fzp-evo-wing"
            style={{
              position: 'absolute',
              top: '3%',
              left: '3%',
              width: '94%',
              height: 'auto',
              filter: 'drop-shadow(0 0 8px rgba(255,210,120,0.45))',
            }}
          />
        )}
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
            filter: petGlowFilter(vis.glowTier),
          }}
        />
        <AccessoryOverlay itemId={bodyId} pet={pet} />
        <AccessoryOverlay itemId={faceId} pet={pet} />
        <AccessoryOverlay itemId={hatId} pet={pet} />
      </div>

      {showParticles > 0 && SPARKLES.slice(0, showParticles).map((sp, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="fzp-evo-sparkle"
          style={{
            position: 'absolute',
            top: sp.top,
            left: sp.left,
            fontSize: size >= 120 ? 15 : 11,
            animationDelay: sp.delay,
            zIndex: 4,
          }}
        >
          {sp.char}
        </span>
      ))}
    </div>
  )
}
