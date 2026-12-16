// Franchise Elo: full-size rating chart, per-season view, and how the rating is calculated.
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Brush, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useLeague } from '../lib/data'
import { Avatar, Card, Tip, TIPS } from '../components/ui'
import { ELO, FINISH, REG_BONUS, franchiseElo, tierOf, TIERS, type EloPoint } from '../lib/elo'
import { tenures } from '../lib/tenure'
import { EloRace } from '../components/EloRace'
// Okabe-Ito colorblind-safe set plus IBM violet, white and gray.
const COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#E6E6E6', '#56B4E9', '#F0E442', '#D55E00', '#785EF0', '#8C8C8C']

const ARCHIVED = 0.4
interface Series { key: string; fid: string; current: boolean; pts: EloPoint[]; name: string; left: number | null; rating: number; peak?: EloPoint; low?: EloPoint }

export default function Elo() {
  const lg = useLeague()
  const e = franchiseElo(lg)
  // Colors follow the franchise, not its rank, so nobody's line changes color when rankings move.
  const slot = Object.fromEntries(Object.keys(e.current).sort().map((id, i) => [id, i]))
  const color = (fid: string) => COLORS[slot[fid] % COLORS.length]
  const years = [...new Set(Object.values(e.history).flat().map((p) => p.season))].sort((a, b) => b - a)
  const mobile = useMobile()
  const [season, setSeason] = useState<'all' | number>('all')
  const [openRule, setOpenRule] = useState<string | null>(null)
  const [focus, setFocus] = useState<Set<string>>(new Set())
  const [archived, setArchived] = useState(false)
  const [rules, setRules] = useState(false)
  const [race, setRace] = useState(false)
  // One line per manager tenure: a takeover ends the old manager's line and starts a new one.
  const all: Series[] = Object.keys(e.history).flatMap((fid) => {
    const runs = tenures(lg, fid)
    const list = runs.length ? runs : [{ managerId: fid, name: lg.memberById[fid]?.name ?? fid, from: -Infinity, to: Infinity }]
    return list.map((t, i) => {
      const pts = e.history[fid].filter((p) => p.season >= t.from && p.season <= t.to)
      const done = pts.filter((p) => p.week > 0)
      const pick = (better: (a: number, b: number) => boolean) => done.reduce((a, p) => (better(p.rating, a.rating) ? p : a), done[0] ?? pts[0])
      const current = i === list.length - 1
      return {
        key: current ? fid : `${fid}|${t.managerId}`, fid, current, pts,
        name: current ? lg.memberById[fid]?.name ?? t.name : t.name,
        left: current ? null : t.to, rating: pts.at(-1)?.rating ?? ELO.start,
        peak: pick((a, b) => a > b), low: pick((a, b) => a < b),
      }
    })
  }).filter((x) => x.pts.length)
  // A single season shows whoever actually ran each team that year.
  const series = all
    .filter((x) => x.current || archived || season !== 'all')
    .filter((x) => season === 'all' || x.pts.some((p) => p.season === season))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.rating - a.rating)
  const toggle = (id: string) => setFocus((f) => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const keys = [...new Set(Object.values(e.history).flat().filter((p) => season === 'all' || p.season === season).map((p) => p.season * 100 + p.week))].sort((a, b) => a - b)
  const data = keys.map((k) => {
    const yr = Math.floor(k / 100), week = k % 100
    const key = season === 'all' ? (week === 0 ? `${yr}` : `${String(yr).slice(2)} W${week}`) : week === 0 ? 'Start' : `W${week}`
    const row: Record<string, number | string | null> = { key }
    for (const x of series) row[x.key] = x.pts.find((p) => p.season === yr && p.week === week)?.rating ?? null
    return row
  })
  const starts = season === 'all' ? data.filter((d) => !String(d.key).includes('W')).map((d) => d.key as string) : []
  const playoffStart = season === 'all' ? null : lg.seasons.find((s) => s.year === season)?.playoffStart
  const vals = data.flatMap((d) => series.map((x) => d[x.key])).filter((v): v is number => typeof v === 'number')
  const step = season === 'all' || mobile ? 500 : 250
  const lo = Math.floor((Math.min(...vals) - 25) / step) * step, hi = Math.ceil((Math.max(...vals) + 25) / step) * step
  const yTicks = Array.from({ length: (hi - lo) / step + 1 }, (_, i) => lo + i * step)
  const shown = (id: string) => !focus.size || focus.has(id)

  return (
    <div className="page">
      <div className="page-head">
        <h1>Elo Ratings</h1>
        <button type="button" className="race-launch" onClick={() => setRace(true)}><span className="race-launch-icon">▶</span> Watch the Elo race</button>
      </div>
      {race && <EloRace lines={all.filter((x) => x.current).map((x) => ({ key: x.key, fid: x.fid, name: x.name, color: color(x.fid), pts: x.pts }))} onClose={() => setRace(false)} />}
      <Card
        title="Rating History"
        sub={mobile ? 'Tap teams to highlight them. Dashed lines mark the tiers.' : 'Click teams to highlight them; drag the handles under the chart to zoom. Dashed lines mark the tiers.'}
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {e.takeovers.length > 0 && (
              <label className="muted small" style={{ display: 'inline-flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={archived} onChange={(ev) => setArchived(ev.target.checked)} />Archived managers
              </label>
            )}
            <select value={season} onChange={(ev) => setSeason(ev.target.value === 'all' ? 'all' : Number(ev.target.value))}>
              <option value="all">All-time</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <Tip text={TIPS.elo} />
          </div>
        }
      >
        <div className="elo-chips">
          {series.map((x, i) => (
            <button key={x.key} type="button" onClick={() => toggle(x.key)} className="elo-chip" style={{ opacity: shown(x.key) ? (x.current ? 1 : 0.7) : 0.45, borderColor: focus.has(x.key) ? color(x.fid) : undefined, cursor: 'pointer' }}>
              <span className="muted">{x.current ? i + 1 : '–'}</span>
              <svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke={color(x.fid)} strokeWidth="3" strokeOpacity={x.current ? 1 : ARCHIVED} /></svg>
              {x.current && <Avatar id={x.fid} size={18} />}<span>{x.name}</span>
              <b>{x.rating}</b>
              {x.current ? <span className={`tier-tag ${tierOf(x.rating).toLowerCase()}`}>{tierOf(x.rating)}</span> : <span className="muted small">left {x.left}</span>}
            </button>
          ))}
          {focus.size > 0 && <button type="button" className="elo-chip" onClick={() => setFocus(new Set())} style={{ cursor: 'pointer' }}>Show all</button>}
        </div>
        <ResponsiveContainer width="100%" height={mobile ? 340 : 620}>
          <LineChart key={String(season)} data={data} margin={mobile ? { top: 8, right: 6, bottom: 0, left: 0 } : { top: 10, right: 20, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="key" stroke="var(--muted)" tick={{ fontSize: mobile ? 10 : 12 }} ticks={season === 'all' ? starts : undefined} interval={season === 'all' ? 0 : 'preserveStartEnd'} />
            <YAxis stroke="var(--muted)" domain={[lo, hi]} ticks={yTicks} allowDecimals={false} width={mobile ? 30 : 48} tick={{ fontSize: mobile ? 10 : 12 }} tickFormatter={mobile ? (v: number) => `${v / 1000}k` : undefined} />
            {starts.map((s) => <ReferenceLine key={s} x={s} stroke="var(--border-strong)" />)}
            {playoffStart && <ReferenceLine x={`W${playoffStart}`} stroke="var(--border-strong)" label={{ value: 'Playoffs', position: 'insideTopRight', fill: 'var(--muted)', fontSize: 10 }} />}
            {TIERS.filter((t) => t.min > 0).map((t) => <ReferenceLine key={t.name} y={t.min} stroke="var(--muted)" strokeDasharray="4 4" label={{ value: t.name, position: 'insideTopLeft', fill: 'var(--muted)', fontSize: 10 }} />)}
            <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)' }} itemSorter={(item) => -Number(item.value ?? 0)} />
            {series.map((x) => (
              <Line key={x.key} dataKey={x.key} name={x.current ? x.name : `${x.name} (left ${x.left})`} stroke={color(x.fid)} strokeWidth={focus.has(x.key) ? 3.5 : 2} strokeOpacity={shown(x.key) ? (x.current ? 1 : ARCHIVED) : 0.12} dot={false} connectNulls isAnimationActive={false} />
            ))}
            {!mobile && data.length > 20 && <Brush dataKey="key" height={24} stroke="var(--muted)" fill="var(--panel-2)" travellerWidth={8} />}
          </LineChart>
        </ResponsiveContainer>
      </Card>

      <Card title="Peaks & Lows" sub="Each manager's highest and lowest rating after any week, counting only their own tenure.">
        <div className="table-wrap elo-peaks">
          <table>
            <thead><tr><th className="hide-sm">#</th><th>Member</th><th style={{ textAlign: 'right' }}>Current</th><th className="hide-sm">Tier</th><th style={{ textAlign: 'right' }}>Peak</th><th style={{ textAlign: 'right' }}>Low</th></tr></thead>
            <tbody>
              {series.map((x, i) => (
                <tr key={x.key} style={x.current ? undefined : { opacity: 0.7 }}>
                  <td className="hide-sm">{x.current ? i + 1 : '–'}</td>
                  <td><Link to={`/member/${x.fid}`} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{x.current && <Avatar id={x.fid} size={18} />}{x.name}</Link>{!x.current && <span className="muted small"> left {x.left}</span>}</td>
                  <td style={{ textAlign: 'right' }}><b>{x.rating}</b></td>
                  <td className="hide-sm"><span className={`tier-tag ${tierOf(x.rating).toLowerCase()}`}>{tierOf(x.rating)}</span></td>
                  <td style={{ textAlign: 'right' }}>{x.peak?.rating} <span className="muted small pl-date">{x.peak && `${mobile ? `'${String(x.peak.season).slice(2)}` : x.peak.season} W${x.peak.week}`}</span></td>
                  <td style={{ textAlign: 'right' }}>{x.low?.rating} <span className="muted small pl-date">{x.low && `${mobile ? `'${String(x.low.season).slice(2)}` : x.low.season} W${x.low.week}`}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="How It's Calculated" sub={mobile && rules ? 'Tap a rule for the details.' : 'Win your matchup, beat the median, finish high.'}
        right={<button type="button" className="elo-chip" style={{ cursor: 'pointer' }} aria-expanded={rules} onClick={() => setRules((v) => !v)}>{rules ? 'Hide' : 'Show'} rules <span aria-hidden>{rules ? '▴' : '▾'}</span></button>}
      >
        {rules && <>
        <div className="elo-rules">
          {[
            ['Start', `${ELO.start}`, `Everyone starts here. Ratings stay within ${ELO.min}–${ELO.max} and move ${ELO.regress * 100}% back toward ${ELO.start} each offseason.`],
            ['Matchup', `±${ELO.game[0]}–${ELO.game[1]}`, `Winner takes from loser. Scales with the margin, maxing out at a ${ELO.marginCap}-point win. Opponent rating doesn't matter.`],
            ['Median', `±${ELO.game[0]}–${ELO.game[1]}`, 'Scored like a matchup against the weekly median, by how far above or below it you finish. A 2-0 week averages about +44.'],
            ['All-play', `±${REG_BONUS[0]}`, 'Paid by all-play record rank (your record vs. every team, every week) after the regular season.'],
            ['Finish', `±${FINISH[0]}`, `Playoff games pay only the margin part of a matchup (0–${ELO.game[1] - ELO.game[0]}), since winning is already rewarded here. The finish is credited week by week as the bracket narrows each team's possible places.`],
            ['New manager', `${ELO.start}`, `A franchise that changes hands resets to ${ELO.start} on a new line (tick Archived managers to see past ones). Nothing is redistributed, so the league average can drift.`],
          ].map(([label, value, text]) => (
            <button
              key={label} type="button" className={`elo-rule${openRule === label ? ' open' : ''}`}
              onClick={() => mobile && setOpenRule((o) => (o === label ? null : label))} aria-expanded={!mobile || openRule === label}
            >
              <span className="muted small">{label}</span>
              <b>{value}</b>
              {(!mobile || openRule === label) && <span className="small">{text}</span>}
            </button>
          ))}
        </div>
        {mobile ? (
          <table className="elo-payouts-v">
            <thead><tr><th>Place</th><th>All-play</th><th>Finish</th></tr></thead>
            <tbody>
              {payouts(FINISH).map((f, i) => (
                <tr key={i}><td className="muted">{ordinal(i + 1)}</td>{[payouts(REG_BONUS)[i], f].map((v, j) => <td key={j}><b className={v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted'}>{signed(v)}</b></td>)}</tr>
              ))}
            </tbody>
          </table>
        ) : <div className="elo-payouts">
          <span />
          {Array.from({ length: 10 }, (_, i) => <span key={i} className="muted small">{ordinal(i + 1)}</span>)}
          {([['All-play', REG_BONUS], ['Finish', FINISH]] as const).map(([label, top]) => (
            <Fragment key={label}>
              <span className="muted small">{label}</span>
              {payouts(top).map((v, i) => <b key={i} className={v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted'}>{signed(v)}</b>)}
            </Fragment>
          ))}
        </div>}
        <div className="elo-tiers">
          {[...TIERS].map((t, i, a) => (
            <span key={t.name}><span className={`tier-tag ${t.name.toLowerCase()}`}>{t.name}</span> <span className="muted small">{t.min ? (i ? `${t.min}–${a[i - 1].min - 1}` : `${t.min}+`) : `<${a[i - 1].min}`}</span></span>
          ))}
        </div>
        </>}
      </Card>
    </div>
  )
}

/** Payouts for places 1–10: the top-half amounts, mirrored as losses for the bottom half. */
function payouts(top: readonly number[]) {
  const half = Array.from({ length: 5 }, (_, i) => top[i] ?? 0)
  return [...half, ...[...half].reverse().map((v) => -v)]
}
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`
const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0')

const PHONE = '(max-width: 640px)'
const isMobile = () => typeof window !== 'undefined' && window.matchMedia(PHONE).matches
function useMobile() {
  const [m, setM] = useState(isMobile)
  useEffect(() => {
    const q = window.matchMedia(PHONE), on = () => setM(q.matches)
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return m
}
