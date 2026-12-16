// Elo race: a popup that replays every manager's rating week by week. Lines draw left to right,
// each manager's avatar rides the tip of their line, and labels jostle as the order changes.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLeague } from '../lib/data'
import type { EloPoint } from '../lib/elo'
import { Icon } from './Icon'

export interface RaceLine { key: string; fid: string; name: string; color: string; pts: EloPoint[] }

const SPEEDS = [{ label: '1×', fps: 5 }, { label: '2×', fps: 10 }, { label: '4×', fps: 20 }]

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
  const [speed, setSpeed] = useState(1)
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(900)
  const mobile = w < 560
  const h = mobile ? 420 : 520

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
  useEffect(() => {
    if (!playing) return
    let raf = 0, last = performance.now()
    const step = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      setF((x) => {
        const nx = Math.min(N - 1, x + dt * SPEEDS[speed].fps)
        if (nx >= N - 1) setPlaying(false)
        return nx
      })
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, N])

  const pad = { l: mobile ? 34 : 48, r: mobile ? 116 : 170, t: 30, b: 26 }
  const X = (i: number) => pad.l + (N > 1 ? i / (N - 1) : 0) * (w - pad.l - pad.r)
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b)

  // Where each line is at frame f (interpolated between weeks), or nothing if it hasn't started.
  const at = (xs: readonly (readonly [number, number])[]) => {
    if (!xs.length || xs[0][0] > f) return null
    let k = 0
    while (k + 1 < xs.length && xs[k + 1][0] <= f) k++
    const [i0, v0] = xs[k], nxt = xs[k + 1]
    if (!nxt) return { i: i0, v: v0, upto: k, done: true }
    const t = (f - i0) / (nxt[0] - i0)
    return { i: i0 + (nxt[0] - i0) * t, v: v0 + (nxt[1] - v0) * t, upto: k, done: false }
  }
  const tips = series.map((s) => ({ s, p: at(s.xs) })).filter((x): x is { s: (typeof series)[number]; p: NonNullable<ReturnType<typeof at>> } => !!x.p)
  // Labels: same order as the lines, nudged apart so they never overlap.
  const gap = mobile ? 17 : 20
  const labels = [...tips].sort((a, b) => b.p.v - a.p.v).map((t) => ({ ...t, ly: Y(t.p.v) }))
  for (let i = 1; i < labels.length; i++) labels[i].ly = Math.max(labels[i].ly, labels[i - 1].ly + gap)
  const over = labels.length ? labels.at(-1)!.ly - (h - pad.b) : 0
  if (over > 0) for (const l of labels) l.ly -= over
  for (let i = labels.length - 2; i >= 0; i--) labels[i].ly = Math.min(labels[i].ly, labels[i + 1].ly - gap)

  const cur = keys[Math.min(N - 1, Math.round(f))] ?? 0
  const yr = Math.floor(cur / 100), wk = cur % 100
  const leader = labels[0]
  const seasons = [...new Set(keys.map((k) => Math.floor(k / 100)))]
  const avatar = (fid: string) => lg.memberById[fid]?.avatar
  const r = mobile ? 10 : 13
  const ticks = Array.from({ length: (hi - lo) / 100 + 1 }, (_, i) => lo + i * 100).filter((v, i, a) => a.length < 12 || i % 2 === 0)

  return createPortal(
    <div className="modal race-modal" role="dialog" aria-label="Elo race" onClick={onClose}>
      <div className="race-box" onClick={(e) => e.stopPropagation()}>
        <header className="race-head">
          <div>
            <div className="race-kicker">The Elo Race</div>
            <div className="race-when"><b>{yr}</b> · {wk === 0 ? 'Preseason' : `Week ${wk}`}</div>
          </div>
          {leader && <div className="race-leader" style={{ borderColor: leader.s.color }}><span>Leading</span><b>{leader.s.name}</b><i>{Math.round(leader.p.v)}</i></div>}
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </header>
        <div ref={wrap} className="race-chart">
          <svg width={w} height={h} role="img" aria-label="Elo ratings over time">
            <defs>
              {tips.map(({ s }) => <clipPath key={s.key} id={`rc-${s.key}`}><circle r={r} /></clipPath>)}
            </defs>
            {seasons.map((y, i) => {
              const xs = keys.map((k, j) => (Math.floor(k / 100) === y ? j : -1)).filter((j) => j >= 0)
              const x0 = X(xs[0]), x1 = X(xs.at(-1)!)
              return (
                <g key={y}>
                  {i % 2 === 0 && <rect x={x0} y={pad.t} width={Math.max(0, x1 - x0)} height={h - pad.t - pad.b} fill="rgba(255,255,255,.025)" />}
                  <text x={x0 + 4} y={pad.t - 10} className="race-year">{y}</text>
                </g>
              )
            })}
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,.05)" />
                <text x={pad.l - 6} y={Y(v) + 4} textAnchor="end" className="race-tick">{mobile ? `${(v / 1000).toFixed(1)}k` : v}</text>
              </g>
            ))}
            <line x1={X(f)} x2={X(f)} y1={pad.t} y2={h - pad.b} stroke="rgba(255,255,255,.12)" strokeDasharray="3 4" />
            {tips.map(({ s, p }) => {
              const pts = s.xs.slice(0, p.upto + 1).map(([i, v]) => `${X(i)},${Y(v)}`)
              pts.push(`${X(p.i)},${Y(p.v)}`)
              return <polyline key={s.key} points={pts.join(' ')} fill="none" stroke={s.color} strokeWidth={mobile ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" opacity={0.9} />
            })}
            {labels.map(({ s, p, ly }) => {
              const tx = X(p.i), ty = Y(p.v)
              const av = avatar(s.fid)
              return (
                <g key={s.key}>
                  <line x1={tx + r} y1={ty} x2={w - pad.r + 8} y2={ly} stroke={s.color} strokeOpacity={0.35} />
                  <g transform={`translate(${tx},${ty})`}>
                    <circle r={r + 2} fill="#0b0c10" stroke={s.color} strokeWidth={2} />
                    {av
                      ? <image href={`https://sleepercdn.com/avatars/thumbs/${av}`} x={-r} y={-r} width={r * 2} height={r * 2} clipPath={`url(#rc-${s.key})`} />
                      : <text textAnchor="middle" y={4} className="race-init">{s.name.slice(0, 2).toUpperCase()}</text>}
                  </g>
                  <text x={w - pad.r + 12} y={ly + 4} className="race-label"><tspan fill={s.color}>●</tspan> {mobile ? s.name.slice(0, 8) : s.name} <tspan className="race-val">{Math.round(p.v)}</tspan></text>
                </g>
              )
            })}
          </svg>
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
