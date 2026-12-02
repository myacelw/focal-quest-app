import { useState } from 'react'
import type { MonsterDef } from '../dex/monster-defs'
import { MonsterImage } from '../dex/MonsterImage'

/** 纯 SVG 头饰叠层，零 AI 出图 */
function HatOverlay({ hatId }: { hatId?: string }) {
  if (!hatId) return null
  switch (hatId) {
    case 'hat-santa':
      return (
        <svg viewBox="0 0 64 40" style={{ position: 'absolute', top: '-22%', left: '16%', width: '68%', pointerEvents: 'none', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.2))' }}>
          <path d="M12 30 C16 8, 38 4, 50 18 L44 26 L12 30 Z" fill="#e63946" />
          <circle cx="52" cy="19" r="5" fill="#fff" />
          <rect x="8" y="26" width="40" height="9" rx="4.5" fill="#fff" />
        </svg>
      )
    case 'hat-crown':
      return (
        <svg viewBox="0 0 64 36" style={{ position: 'absolute', top: '-20%', left: '22%', width: '56%', pointerEvents: 'none', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.2))' }}>
          <path d="M8 30 L12 10 L24 20 L32 6 L40 20 L52 10 L56 30 Z" fill="#ffd93d" stroke="#e09f00" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="32" cy="22" r="3" fill="#ff5c86" />
        </svg>
      )
    case 'hat-bow':
      return (
        <svg viewBox="0 0 64 36" style={{ position: 'absolute', top: '-14%', left: '24%', width: '52%', pointerEvents: 'none', filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.18))' }}>
          <path d="M32 18 L10 6 L10 30 Z" fill="#ff6b9d" />
          <path d="M32 18 L54 6 L54 30 Z" fill="#ff6b9d" />
          <circle cx="32" cy="18" r="6" fill="#ffd93d" />
        </svg>
      )
    case 'hat-star':
      return (
        <svg viewBox="0 0 40 40" style={{ position: 'absolute', top: '-12%', right: '8%', width: '38%', pointerEvents: 'none', filter: 'drop-shadow(0 2px 3px rgba(255,190,0,0.6))' }}>
          <path d="M20 3 L24.5 14 L36 15 L27 23 L29.5 35 L20 29 L10.5 35 L13 23 L4 15 L15.5 14 Z" fill="#ffd93d" stroke="#f59f00" strokeWidth="1.5" />
        </svg>
      )
    case 'hat-glasses':
      return (
        <svg viewBox="0 0 80 32" style={{ position: 'absolute', top: '26%', left: '14%', width: '72%', pointerEvents: 'none' }}>
          <rect x="4" y="6" width="30" height="18" rx="6" fill="#231942" stroke="#ffd93d" strokeWidth="2.5" />
          <rect x="46" y="6" width="30" height="18" rx="6" fill="#231942" stroke="#ffd93d" strokeWidth="2.5" />
          <line x1="34" y1="14" x2="46" y2="14" stroke="#ffd93d" strokeWidth="3" />
        </svg>
      )
    case 'hat-wizard':
      return (
        <svg viewBox="0 0 64 44" style={{ position: 'absolute', top: '-28%', left: '16%', width: '68%', pointerEvents: 'none', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.25))' }}>
          <ellipse cx="32" cy="36" rx="28" ry="6" fill="#5e3fd3" />
          <path d="M16 35 L30 4 L48 35 Z" fill="#6c4bf0" />
          <path d="M20 29 Q32 32 44 29" stroke="#ffd93d" strokeWidth="3.5" fill="none" />
          <circle cx="31" cy="16" r="2.5" fill="#ffd93d" />
        </svg>
      )
    default:
      return null
  }
}

function auraStyle(auraId?: string): string | undefined {
  switch (auraId) {
    case 'aura-stardust':
      return '0 0 0 4px rgba(255, 217, 61, 0.45), 0 0 18px 4px rgba(139, 108, 255, 0.45)'
    case 'aura-frost':
      return '0 0 0 4px rgba(130, 224, 255, 0.55), 0 0 20px 5px rgba(78, 205, 196, 0.5)'
    case 'aura-rainbow':
      return '0 0 0 4px rgba(255, 107, 157, 0.45), 0 0 20px 6px rgba(255, 217, 61, 0.55)'
    case 'aura-flame':
      return '0 0 0 4px rgba(255, 107, 107, 0.55), 0 0 22px 6px rgba(255, 138, 91, 0.65)'
    default:
      return undefined
  }
}

export function CompanionAvatar({
  def,
  shiny,
  hatId,
  auraId,
  size = 88,
  interactive = false,
}: {
  def: MonsterDef
  shiny?: boolean
  hatId?: string
  auraId?: string
  size?: number
  interactive?: boolean
}) {
  const [hop, setHop] = useState(false)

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
        cursor: interactive ? 'pointer' : undefined,
        transition: 'transform 0.25s cubic-bezier(0.2, 1.4, 0.4, 1)',
        transform: hop ? 'translateY(-10px) scale(1.06)' : 'none',
        userSelect: 'none',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: Math.round(size * 0.24),
          overflow: 'hidden',
          background: 'rgba(255,255,255,0.85)',
          boxShadow: auraStyle(auraId),
        }}
      >
        <MonsterImage def={def} shiny={shiny} />
      </div>
      <HatOverlay hatId={hatId} />
    </div>
  )
}
