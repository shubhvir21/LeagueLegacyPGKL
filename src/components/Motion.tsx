// Small game-day motion: numbers that count up on first show, and scores that flash when they change.
// Both stand still for people who ask their system for reduced motion.
import { useEffect, useRef, useState, type ReactNode } from 'react'

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Counts from 0 up to `to` once, easing out, when first rendered. */
export function CountUp({ to, decimals = 0, ms = 700 }: { to: number; decimals?: number; ms?: number }) {
  const [v, setV] = useState(() => (reduced() ? to : 0))
  useEffect(() => {
    if (reduced()) { setV(to); return }
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      setV(to * (1 - (1 - t) ** 3))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    // Background tabs pause animation frames: make sure the real value always lands.
    const done = setTimeout(() => setV(to), ms + 100)
    return () => { cancelAnimationFrame(raf); clearTimeout(done) }
  }, [to, ms])
  return <>{v.toFixed(decimals)}</>
}

/** Wraps a live number; when `value` goes up it flashes green, when it goes down, red. */
export function Flash({ value, children }: { value: number; children: ReactNode }) {
  const prev = useRef(value)
  const [dir, setDir] = useState<'up' | 'down' | null>(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (value === prev.current) return
    setDir(value > prev.current ? 'up' : 'down')
    setN((x) => x + 1)
    prev.current = value
  }, [value])
  return <span key={n} className={dir ? `flash flash-${dir}` : undefined}>{children}</span>
}
