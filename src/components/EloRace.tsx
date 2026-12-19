// Elo race: a popup that replays every manager's rating week by week as a bar-chart race.
// Bars grow and shrink with each rating and slide past each other as the order changes.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLeague } from '../lib/data'
import type { EloPoint } from '../lib/elo'
import { Icon } from './Icon'

export interface RaceLine { key: string; fid: string; name: string; color: string; pts: EloPoint[] }

/** Light colors (white, gold, light blue) get dark text; everything else gets white. */
const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 150
}

const SPEEDS = [{ label: '1×', fps: 2.5 }, { label: '2×', fps: 5 }, { label: '4×', fps: 10 }]

export function EloRace({ lines, onClose }: { lines: RaceLine[]; onClose: () => void }) {
  const lg = useLeague()
  const keys = useMemo(() => [...new Set(lines.flatMap((l) => l.pts.map((p) => p.season * 100 + p.week)))].sort((a, b) => a - b), [lines])
  const N = keys.length
  const idx = useMemo(() => new Map(keys.map((k, i) => [k, i])), [keys])
  // Each line as [frame index, rating] pairs.
  const series = useMemo(() => lines.map((l) => ({ ...l, xs: l.pts.map((p) => [idx.get(p.season * 100 + p.week)!, p.rating] as const) })), [lines, idx])
  const all = series.flatMap((s) => s.xs.map((x) => x[1]))
  const lo = Math.floor((Math.min(...all) - 40) / 100) * 100, hi = Math.ceil((Math.max(...all) + 40) / 100) * 100

  const [f, setF] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(900)
  const mobile = w < 560

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    document.body.classList.add('no-scroll')
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === ' ') { e.preventDefault(); setPlaying((p) => !p) } }
    window.addEventListener('keydown', key)
    return () => { document.body.classList.remove('no-scroll'); window.removeEventListener('keydown', key) }
  }, [onClose])
  // One loop drives everything: it advances the frame while playing and ticks `now` every frame,
  // so row positions can glide toward their slot in step with the bars (no CSS timers to drift).
  const [now, setNow] = useState(() => performance.now())
  const playRef = useRef(playing), speedRef = useRef(speed)
  playRef.current = playing
  speedRef.current = speed
  useEffect(() => {
    let raf = 0, last = performance.now()
    const step = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000)
      last = t
      if (playRef.current) {
        setF((x) => {
          const nx = Math.min(N - 1, x + dt * SPEEDS[speedRef.current].fps)
          if (nx >= N - 1) setPlaying(false)
          return nx
        })
      }
      setNow(t)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [N])

  // Where each manager is at frame f (interpolated between weeks), or nothing if they haven't started.
  const at = (xs: readonly (readonly [number, number])[]) => {
    if (!xs.length || xs[0][0] > f) return null
    let k = 0
    while (k + 1 < xs.length && xs[k + 1][0] <= f) k++
    const [i0, v0] = xs[k], nxt = xs[k + 1]
    if (!nxt) return v0
    return v0 + (nxt[1] - v0) * ((f - i0) / (nxt[0] - i0))
  }
  const bars = series.map((s) => ({ s, v: at(s.xs) })).filter((x): x is { s: (typeof series)[number]; v: number } => x.v != null).sort((a, b) => b.v - a.v)
  const rank = new Map(bars.map((b, i) => [b.s.key, i]))
  const cur = keys[Math.min(N - 1, Math.round(f))] ?? 0
  const yr = Math.floor(cur / 100), wk = cur % 100
  const leader = bars[0]
  const avatar = (fid: string) => lg.memberById[fid]?.avatar
  const rowH = mobile ? 34 : 44
  // Each row eases toward its current slot; swaps start the instant two ratings cross.
  const ys = useRef<Record<string, number>>({})
  const lastNow = useRef(now)
  const dtR = Math.max(0, Math.min(0.1, (now - lastNow.current) / 1000))
  lastNow.current = now
  const ease = 1 - Math.exp(-dtR * 14)
  for (const sr of series) {
    const target = (rank.get(sr.key) ?? series.length) * rowH
    const prev = ys.current[sr.key]
    ys.current[sr.key] = prev == null || Math.abs(target - prev) < 0.5 ? target : prev + (target - prev) * ease
  }
  // Bars start just under the lowest rating of the whole race, so differences stay visible.
  const base = lo - 100
  // Leave room after the bar for the avatar and rating.
  const width = (v: number) => `calc((100% - ${mobile ? 64 : 90}px) * ${Math.max(0.03, (v - base) / (hi - base)).toFixed(4)})`

  return createPortal(
    <div className="modal race-modal" role="dialog" aria-label="Elo race" onClick={onClose}>
      <div className="race-box" onClick={(e) => e.stopPropagation()}>
        <header className="race-head">
          <div>
            <div className="race-kicker">The Elo Race</div>
            <div className="race-when"><b>{yr}</b> · {wk === 0 ? 'Preseason' : `Week ${wk}`}</div>
          </div>
          {leader && <div className="race-leader" style={{ borderColor: leader.s.color }}><span>Leading</span><b>{leader.s.name}</b><i>{Math.round(leader.v)}</i></div>}
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </header>
        <div ref={wrap} className="race-chart race-bars" style={{ height: series.length * rowH }}>
          {series.map((sr) => {
            const i = rank.get(sr.key)
            const b = i == null ? null : bars[i]
            const av = avatar(sr.fid)
            // Short bars can't fit the name: it moves outside, after the rating.
            const outside = !b || (b.v - base) / (hi - base) < (mobile ? 0.42 : 0.24)
            return (
              <div key={sr.key} className={`race-bar-row ${b ? '' : 'waiting'}`} style={{ transform: `translateY(${ys.current[sr.key]}px)`, height: rowH }}>
                <span className="race-rank">{i == null ? '' : i + 1}</span>
                <div className="race-bar-track">
                  <div className="race-bar" style={{ width: b ? width(b.v) : '0%', background: `linear-gradient(90deg, ${sr.color}cc, ${sr.color})`, boxShadow: i === 0 ? `0 0 18px ${sr.color}66` : undefined }}>
                    {!outside && <span className="race-bar-name" style={{ color: isLight(sr.color) ? '#0b0c10' : '#fff' }}>{sr.name}</span>}
                  </div>
                  <span className="race-bar-tip">
                    {av ? <img src={`https://sleepercdn.com/avatars/thumbs/${av}`} alt="" /> : <i>{sr.name.slice(0, 2).toUpperCase()}</i>}
                    <b>{b ? Math.round(b.v).toLocaleString() : ''}</b>
                    {outside && <span className="race-bar-out">{sr.name}</span>}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
        <footer className="race-controls">
          <button className="race-btn primary" onClick={() => { if (f >= N - 1) setF(0); setPlaying(!playing) }} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? '❚❚' : f >= N - 1 ? '↺' : '▶'}
          </button>
          <input type="range" min={0} max={N - 1} step={0.01} value={f} onChange={(e) => { setPlaying(false); setF(Number(e.target.value)) }} aria-label="Week" />
          <div className="race-speeds">
            {SPEEDS.map((s, i) => <button key={s.label} className={`race-btn ${i === speed ? 'on' : ''}`} onClick={() => setSpeed(i)}>{s.label}</button>)}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
