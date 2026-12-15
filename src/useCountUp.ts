import { useEffect, useState } from 'react'

const lastShown = new Map<string, number>()

/**
 * 数字缓动滚动到 target（easeOutCubic）。
 * 传入 cacheKey 后会记住上次已展示过的稳态数值：切子页再回首页且数值未变时直接显示终值，
 * 只有数值真正增长或首次加载时才从上一稳态平滑滚到新值，不再每次切页从 0 闪烁半截数字。
 */
export function useCountUp(target: number, ms = 750, cacheKey?: string): number {
  const cached = cacheKey ? lastShown.get(cacheKey) : undefined
  const [n, setN] = useState(cached ?? 0)
  useEffect(() => {
    if (target <= 0) {
      setN(0)
      if (cacheKey) lastShown.set(cacheKey, 0)
      return
    }
    const from = cacheKey ? (lastShown.get(cacheKey) ?? 0) : 0
    // 已处于目标值或尊重"减少动效"偏好：直接给最终值
    if (from === target || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setN(target)
      if (cacheKey) lastShown.set(cacheKey, target)
      return
    }
    let raf = 0
    let start = 0
    const step = (now: number) => {
      if (!start) start = now
      const p = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - p, 3)
      setN(Math.round(from + (target - from) * eased))
      if (p < 1) {
        raf = requestAnimationFrame(step)
      } else if (cacheKey) {
        lastShown.set(cacheKey, target)
      }
    }
    raf = requestAnimationFrame(step)
    // 保底：万一 rAF 被节流/页面不在前台，ms 后直接给最终值，避免数字卡在中途
    const fallback = window.setTimeout(() => {
      setN(target)
      if (cacheKey) lastShown.set(cacheKey, target)
    }, ms + 120)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(fallback)
    }
  }, [target, ms, cacheKey])
  return n
}
