import { useMemo, useState, type ReactNode } from 'react'
import {
  CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts'
import { useLeague } from '../lib/data'
import { managementCached, managementCareer, type ManagerSeason } from '../lib/management'
import { playersOf, type Move, type Trade } from '../lib/players'
import { fmt } from '../lib/stats'
import { Avatar, Card, MemberLink } from '../components/ui'
import { PlayerLink } from '../components/PlayerLink'
import { Icon } from '../components/Icon'
import { ManagerTable } from './Management'
import { signed } from './History'

// Front Office: report cards, trade ledger, waiver wire and lineup work.
// Grades are display-only: the underlying numbers come from lib/management and lib/players.

const TABS = ['Overview', 'Trades', 'Waivers', 'Lineups'] as const
type Tab = (typeof TABS)[number]
type Row = ManagerSeason & { seasons?: number }
type Axis = 'Lineups' | 'Waivers' | 'Trades' | 'Draft'

const GRADE_TIP = 'Grades compare managers in the selected view: 50 = league average. Lineups use Coach Score; Waivers, Trades and Draft/Keepers use net lineup points and draft surplus relative to the league.'

const zs = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length || 1)) || 1
  return xs.map((x) => (x - m) / sd)
}
const to100 = (z: number) => Math.max(0, Math.min(100, 50 + 20 * z))
export function letter(v: number) {
  return v >= 80 ? 'A+' : v >= 70 ? 'A' : v >= 62 ? 'B+' : v >= 55 ? 'B' : v >= 48 ? 'C+' : v >= 40 ? 'C' : v >= 30 ? 'D' : 'F'
}
const gradeTone = (v: number) => (v >= 62 ? 'good' : v >= 40 ? 'mid' : 'bad')

const STRONG: Record<Axis, string> = { Lineups: 'Lineup sharp', Waivers: 'Waiver hawk', Trades: 'Deal maker', Draft: 'Draft savant' }
const WEAK: Record<Axis, string> = { Lineups: 'bench blunderer', Waivers: 'quiet on the wire', Trades: 'gets fleeced', Draft: 'draft-day whiffs' }

function identity(g: Record<Axis, number | null>, trades: number) {
  const axes = (Object.entries(g) as [Axis, number | null][]).filter((x): x is [Axis, number] => x[1] != null).sort((a, b) => b[1] - a[1])
  if (!axes.length) return 'No track record yet'
  const [best, worst] = [axes[0], axes.at(-1)!]
  if (best[1] - worst[1] < 12) return best[1] >= 55 ? 'Well-rounded operator' : 'Steady, unspectacular'
  const weak = worst[0] === 'Trades' && trades === 0 ? 'trade-shy' : WEAK[worst[0]]
  return `${STRONG[best[0]]}, ${weak}`
}

export default function FrontOffice() {
  const lg = useLeague()
  const all = useMemo(() => managementCached(lg), [lg])
  const years = useMemo(() => [...new Set(all.map((r) => r.season))].sort((a, b) => b - a), [all])
  const [view, setView] = useState('All-Time')
  const [member, setMember] = useState('ALL')
  const [tab, setTab] = useState<Tab>('Overview')

  const inProgress = view !== 'All-Time' && all.find((r) => r.season === Number(view))?.inProgress
  const members = useMemo(() => {
    const ids = new Set((view === 'All-Time' ? all : all.filter((r) => r.season === Number(view))).map((r) => r.memberId))
    return lg.members.filter((m) => ids.has(m.id))
  }, [lg, all, view])

  return (
    <div className="page fo-page">
      <header className="fo-head">
        <div className="fo-head-main">
          <div className="fo-eyebrow">{view}</div>
          <h1>Front Office</h1>
          <p className="muted">Report cards, the trade ledger and the waiver wire.</p>
        </div>
        <nav className="fo-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
          ))}
        </nav>
      </header>

      <div className="fo-filters">
        <div className="fo-chips" aria-label="Season">
          {['All-Time', ...years.map(String)].map((y) => (
            <button key={y} className={`fo-chip ${view === y ? 'active' : ''}`} onClick={() => setView(y)}>{y}</button>
          ))}
        </div>
        <div className="fo-chips" aria-label="Franchise">
          <button className={`fo-chip ${member === 'ALL' ? 'active' : ''}`} onClick={() => setMember('ALL')}>Everyone</button>
          {members.map((m) => (
            <button key={m.id} className={`fo-chip ${member === m.id ? 'active' : ''}`} onClick={() => setMember(member === m.id ? 'ALL' : m.id)}>
              <Avatar id={m.id} size={16} /> {m.name}
            </button>
          ))}
        </div>
      </div>

      {inProgress && <div className="banner">{view} is in progress. Numbers cover weeks played so far.</div>}

      {tab === 'Overview' && <Overview view={view} member={member} onPick={(id) => setMember(member === id ? 'ALL' : id)} />}
      {tab === 'Trades' && <TradeLedger view={view} member={member} />}
      {tab === 'Waivers' && <WaiverWire view={view} member={member} />}
      {tab === 'Lineups' && <Lineups view={view} member={member} />}
    </div>
  )
}

// ---------- Overview: report cards ----------

function useGrades(view: string) {
  const lg = useLeague()
  const pm = playersOf(lg)
  return useMemo(() => {
    const all = managementCached(lg)
    const rows: Row[] = view === 'All-Time' ? managementCareer(all) : all.filter((r) => r.season === Number(view))
    const zW = zs(rows.map((r) => r.waiverValue)), zT = zs(rows.map((r) => r.tradeValue))
    // Draft/keepers: average per-season pick surplus over finished seasons.
    const picks = pm.picks.filter((p) => !p.pending && (view === 'All-Time' || p.season === Number(view)))
    const draftBy: Record<string, number | null> = {}
    for (const r of rows) {
      const mine = picks.filter((p) => p.memberId === r.memberId)
      const seasons = new Set(mine.map((p) => p.season)).size
      draftBy[r.memberId] = seasons ? mine.reduce((a, p) => a + p.surplus, 0) / seasons : null
    }
    const withDraft = rows.filter((r) => draftBy[r.memberId] != null)
    const zD = zs(withDraft.map((r) => draftBy[r.memberId]!))
    const dScore = Object.fromEntries(withDraft.map((r, i) => [r.memberId, to100(zD[i])]))
    return rows.map((r, i) => {
      const g: Record<Axis, number | null> = { Lineups: r.coachScore, Waivers: to100(zW[i]), Trades: r.trades ? to100(zT[i]) : null, Draft: dScore[r.memberId] ?? null }
      return { r, g, overall: r.managerScore, identity: identity(g, r.trades) }
    }).sort((a, b) => b.overall - a.overall)
  }, [lg, pm, view])
}

function Overview({ view, member, onPick }: { view: string; member: string; onPick: (id: string) => void }) {
  const lg = useLeague()
  const grades = useGrades(view)
  const name = (id: string) => lg.memberById[id]?.name ?? id
  const top = (k: Axis) => [...grades].filter((x) => x.g[k] != null).sort((a, b) => b.g[k]! - a.g[k]!)[0]
  const awards: { icon: string; label: string; k: Axis }[] = [
    { icon: 'crown', label: 'Best coach', k: 'Lineups' },
    { icon: 'plus', label: 'Waiver hawk', k: 'Waivers' },
    { icon: 'swap', label: 'Best trader', k: 'Trades' },
    { icon: 'target', label: 'Best drafter', k: 'Draft' },
  ]
  return (
    <>
      <div className="fo-awards">
        {awards.map((a) => {
          const w = top(a.k)
          return w ? (
            <button key={a.k} className="fo-award" onClick={() => onPick(w.r.memberId)}>
              <span className="fo-award-icon"><Icon name={a.icon} size={15} /></span>
              <span className="fo-award-body"><span className="fo-award-label">{a.label}</span><b>{name(w.r.memberId)}</b></span>
              <span className={`fo-grade sm ${gradeTone(w.g[a.k]!)}`}>{letter(w.g[a.k]!)}</span>
            </button>
          ) : null
        })}
      </div>

      <section>
        <div className="fo-section-head">
          <h2>Report Cards</h2>
          <span className="tip muted small" title={GRADE_TIP}>How grades work ⓘ</span>
        </div>
        <div className="fo-cards">
          {grades.map((x, i) => (
            <ReportCard key={x.r.memberId} rank={i + 1} {...x} dim={member !== 'ALL' && member !== x.r.memberId} onPick={() => onPick(x.r.memberId)} />
          ))}
        </div>
      </section>
    </>
  )
}

function ReportCard({ rank, r, g, overall, identity, dim, onPick }: { rank: number; r: Row; g: Record<Axis, number | null>; overall: number; identity: string; dim: boolean; onPick: () => void }) {
  const lg = useLeague()
  const data = (Object.keys(g) as Axis[]).map((k) => ({ k: k === 'Draft' ? 'Draft' : k, v: g[k] ?? 0 }))
  return (
    <article className={`fo-card ${dim ? 'dim' : ''}`} onClick={onPick}>
      <header className="fo-card-head">
        <span className="fo-rank">#{rank}</span>
        <Avatar id={r.memberId} size={36} />
        <div className="fo-card-name">
          <MemberLink id={r.memberId} avatar={false} />
          <span className="fo-identity">{identity}</span>
        </div>
        <div className={`fo-grade lg ${gradeTone(overall)}`} title={`Manager Score ${Math.round(overall)}`}>{letter(overall)}</div>
      </header>
      <div className="fo-card-body">
        <div className="fo-radar" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={data} outerRadius="58%" margin={{ top: 4, right: 18, bottom: 4, left: 18 }}>
              <PolarGrid stroke="var(--border-strong)" />
              <PolarAngleAxis dataKey="k" tick={{ fill: 'var(--muted)', fontSize: 9.5 }} />
              <Radar dataKey="v" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.28} isAnimationActive={false} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
        <ul className="fo-subgrades">
          {(Object.keys(g) as Axis[]).map((k) => (
            <li key={k}>
              <span>{k === 'Draft' ? 'Draft / Keepers' : k}</span>
              {g[k] == null ? <span className="fo-grade sm na">—</span> : <span className={`fo-grade sm ${gradeTone(g[k]!)}`}>{letter(g[k]!)}</span>}
            </li>
          ))}
        </ul>
      </div>
      <footer className="fo-card-foot muted small">
        <span>{r.efficiency.toFixed(1)}% lineup eff.</span>
        <span>{signed(r.waiverValue)} waivers</span>
        <span>{r.trades} trade{r.trades === 1 ? '' : 's'}</span>
      </footer>
    </article>
  )
}

// ---------- Trades: ledger ----------

const TRADE_TIP = 'Lineup points gained the rest of that season: each week, your actual best lineup minus the best lineup you would have had without the trade. Draft picks are listed but not valued yet.'

function verdict(t: Trade) {
  const sides = [...t.sides].sort((a, b) => b.value - a.value)
  const gap = sides[0].value - (sides.at(-1)?.value ?? 0)
  const weeks = Math.max(...t.sides.map((s) => s.weekly.length))
  if (weeks < 3) return { label: 'Too early', cls: 'early', gap, winner: null as string | null }
  if (gap >= 60) return { label: 'Fleece', cls: 'fleece', gap, winner: sides[0].memberId }
  if (gap >= 20) return { label: 'Win', cls: 'win', gap, winner: sides[0].memberId }
  return { label: 'Fair', cls: 'fair', gap, winner: null }
}

function TradeLedger({ view, member }: { view: string; member: string }) {
  const lg = useLeague()
  const pm = playersOf(lg)
  const [sort, setSort] = useState<'Biggest' | 'Recent'>('Biggest')
  const trades = pm.trades
    .filter((t) => (view === 'All-Time' || t.season === Number(view)) && (member === 'ALL' || t.sides.some((s) => s.memberId === member)))
    .filter((t) => t.sides.some((s) => s.gets.length || s.gives.length || s.picksIn.length))
  const sorted = [...trades].sort((a, b) => (sort === 'Recent' ? b.created - a.created : verdict(b).gap - verdict(a).gap))
  const counts = trades.reduce<Record<string, number>>((acc, t) => { const v = verdict(t).label; acc[v] = (acc[v] ?? 0) + 1; return acc }, {})
  return (
    <section>
      <div className="fo-section-head">
        <h2>Trade Ledger <span className="muted small">{trades.length} trades{Object.entries(counts).map(([k, n]) => ` · ${n} ${k.toLowerCase()}`).join('')}</span></h2>
        <div className="fo-chips tight">
          {(['Biggest', 'Recent'] as const).map((s) => <button key={s} className={`fo-chip ${sort === s ? 'active' : ''}`} onClick={() => setSort(s)}>{s}</button>)}
          <span className="tip muted small" title={TRADE_TIP}>ⓘ</span>
        </div>
      </div>
      <div className="fo-ledger">
        {sorted.map((t) => <TradeCard key={t.created} t={t} />)}
        {!sorted.length && <p className="muted">No trades in this view.</p>}
      </div>
    </section>
  )
}

function TradeCard({ t }: { t: Trade }) {
  const lg = useLeague()
  const [open, setOpen] = useState(false)
  const v = verdict(t)
  const [a, b] = t.sides
  const share = !b ? 50 : v.winner === a.memberId ? 50 + 50 * Math.min(1, v.gap / 120) : v.winner === b.memberId ? 50 - 50 * Math.min(1, v.gap / 120) : 50 + (a.value - b.value) / 4
  const series = useMemo(() => {
    const weeks = [...new Set(t.sides.flatMap((s) => s.weekly.map((w) => w.week)))].sort((x, y) => x - y)
    const run: Record<string, number> = {}
    return weeks.map((w) => {
      const pt: Record<string, number> = { week: w }
      for (const s of t.sides) { run[s.memberId] = (run[s.memberId] ?? 0) + (s.weekly.find((x) => x.week === w)?.v ?? 0); pt[s.memberId] = Math.round(run[s.memberId] * 10) / 10 }
      return pt
    })
  }, [t])
  const colors = ['var(--accent)', 'var(--gold)', 'var(--pos)', 'var(--accent-2)']
  return (
    <article className={`fo-trade ${open ? 'open' : ''}`}>
      <header className="fo-trade-head">
        <span className="muted small">{t.season} · Week {t.week}</span>
        <span className={`fo-verdict ${v.cls}`}>{v.label}</span>
      </header>
      <div className="fo-trade-sides">
        {t.sides.map((s, i) => (
          <div key={s.memberId} className={`fo-trade-side ${v.winner === s.memberId ? 'winner' : ''}`}>
            <div className="fo-trade-who">
              <span className="fo-dot" style={{ background: colors[i % colors.length] }} />
              <MemberLink id={s.memberId} />
              <b className={s.value >= 0 ? 'pos' : 'neg'}>{signed(s.value)}</b>
            </div>
            <div className="fo-trade-gets">
              <span className="muted small">Gets</span>
              {s.gets.map((p) => <PlayerLink key={p} id={p} />)}
              {s.picksIn.map((p, j) => <span key={`${p}-${j}`} className="pill" style={{ marginLeft: 0 }}>{p} pick</span>)}
              {!s.gets.length && !s.picksIn.length && <span className="muted small">nothing</span>}
            </div>
          </div>
        ))}
      </div>
      {b && (
        <div className="fo-tug" title={`Gap ${fmt(v.gap, 1)} lineup pts`}>
          <span style={{ width: `${Math.max(4, Math.min(96, share))}%` }} />
        </div>
      )}
      <button className="fo-trade-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Hide' : 'How it aged'} <Icon name={open ? 'minus' : 'plus'} size={12} />
      </button>
      {open && (
        <div className="fo-trade-chart">
          {series.length ? (
            <ResponsiveContainer width="100%" height={170}>
              <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="week" stroke="var(--muted)" fontSize={11} tickFormatter={(w) => `W${w}`} />
                <YAxis stroke="var(--muted)" fontSize={11} />
                <ReferenceLine y={0} stroke="var(--border-strong)" />
                <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 12 }} labelFormatter={(w) => `Week ${w}`}
                  formatter={(val, k) => [signed(Number(val)), lg.memberById[String(k)]?.name ?? String(k)]} />
                {t.sides.map((s, i) => <Line key={s.memberId} dataKey={s.memberId} stroke={colors[i % colors.length]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
              </LineChart>
            </ResponsiveContainer>
          ) : <p className="muted small">No weeks played since this trade.</p>}
          <p className="muted small">Running total of lineup points each side gained from the deal.</p>
        </div>
      )}
    </article>
  )
}

// ---------- Waivers: timeline, Moneyball ----------

function WaiverWire({ view, member }: { view: string; member: string }) {
  const lg = useLeague()
  const pm = playersOf(lg)
  const years = [...new Set(pm.moves.map((m) => m.season))].sort((a, b) => b - a)
  const year = view === 'All-Time' ? years[0] : Number(view)
  const moves = pm.moves.filter((m) => m.season === year)
  const scoped = (view === 'All-Time' ? pm.moves : moves).filter((m) => member === 'ALL' || m.memberId === member)
  const drops = pm.drops.filter((d) => (view === 'All-Time' || d.season === year) && (member === 'ALL' || d.memberId === member))
  const bestAdds = [...scoped].sort((a, b) => b.value - a.value).slice(0, 5)
  const gotAway = [...drops].sort((a, b) => b.after - a.after).filter((d) => d.after > 0).slice(0, 5)
  return (
    <>
      {year != null && <WaiverTimeline year={year} moves={moves} member={member} note={view === 'All-Time' ? `Showing ${year}. Pick a season to see another year.` : undefined} />}
      <div className="two-col">
        <Card title="Best Adds" sub="Net lineup points: pickup gain minus drop cost.">
          <ol className="fo-list">
            {bestAdds.map((m) => <MoveRow key={`${m.created}-${m.playerId}`} m={m} />)}
            {!bestAdds.length && <li className="muted">No moves.</li>}
          </ol>
        </Card>
        <Card title="The One That Got Away" sub="Cuts that came back to bite: lineup points the dropper missed.">
          <ol className="fo-list">
            {gotAway.map((d) => (
              <li key={`${d.created}-${d.playerId}`} className="fo-list-row">
                <div className="fo-list-main">
                  <div><PlayerLink id={d.playerId} /></div>
                  <div className="muted small"><MemberLink id={d.memberId} avatar={false} /> cut him · {d.season} W{d.week}</div>
                </div>
                <b className="neg fo-list-num">−{fmt(d.after, 1)}</b>
              </li>
            ))}
            {!gotAway.length && <li className="muted">No costly drops.</li>}
          </ol>
        </Card>
      </div>
      <Moneyball view={view} member={member} />
    </>
  )
}

function MoveRow({ m }: { m: Move }) {
  return (
    <li className="fo-list-row">
      <div className="fo-list-main">
        <div><PlayerLink id={m.playerId} /> {m.bid ? <span className="pill">${m.bid}</span> : m.type === 'free_agent' ? <span className="pill">FA</span> : null}</div>
        <div className="muted small"><MemberLink id={m.memberId} avatar={false} /> · {m.season} W{m.week}{m.dropId && <> · cut <PlayerLink id={m.dropId} /></>}</div>
      </div>
      <b className={`fo-list-num ${m.value >= 0 ? 'pos' : 'neg'}`}>{signed(m.value)}</b>
    </li>
  )
}

function WaiverTimeline({ year, moves, member, note }: { year: number; moves: Move[]; member: string; note?: string }) {
  const lg = useLeague()
  const pm = playersOf(lg)
  const ids = [...new Set(moves.map((m) => m.memberId))].sort((a, b) => (lg.memberById[a]?.name ?? '').localeCompare(lg.memberById[b]?.name ?? ''))
  const maxWeek = Math.max(1, ...moves.map((m) => m.week))
  const maxAbs = Math.max(1, ...moves.map((m) => Math.abs(m.value)))
  const best = new Set([...moves].sort((a, b) => b.value - a.value).slice(0, 3).map((m) => m.created + m.playerId))
  const worst = new Set([...moves].sort((a, b) => a.value - b.value).filter((m) => m.value < 0).slice(0, 3).map((m) => m.created + m.playerId))
  const [hover, setHover] = useState<Move | null>(null)
  const W = 100 / maxWeek
  return (
    <Card title={`${year} Waiver Wire`} sub={note ?? 'Every pickup by week. Bigger dots added more lineup points; red ones cost points.'}>
      <div className="fo-wire" onMouseLeave={() => setHover(null)}>
        <div className="fo-wire-weeks">
          <span />
          <div>{Array.from({ length: maxWeek }, (_, i) => <span key={i} style={{ width: `${W}%` }}>{(i + 1) % 2 || maxWeek < 10 ? i + 1 : ''}</span>)}</div>
        </div>
        {ids.map((id) => (
          <div key={id} className={`fo-wire-row ${member !== 'ALL' && member !== id ? 'dim' : ''}`}>
            <span className="fo-wire-name"><Avatar id={id} size={18} /> {lg.memberById[id]?.name}</span>
            <div className="fo-wire-track">
              {moves.filter((m) => m.memberId === id).map((m) => {
                const k = m.created + m.playerId
                const size = 7 + 15 * Math.sqrt(Math.abs(m.value) / maxAbs)
                return (
                  <button
                    key={k}
                    className={`fo-wire-dot ${m.value >= 0 ? 'pos' : 'neg'} ${best.has(k) ? 'best' : ''} ${worst.has(k) ? 'worst' : ''}`}
                    style={{ left: `${(m.week - 0.5) * W}%`, width: size, height: size }}
                    onMouseEnter={() => setHover(m)} onFocus={() => setHover(m)} onClick={() => setHover(m)}
                    aria-label={`${pm.info[m.playerId]?.name ?? m.playerId}, week ${m.week}, ${signed(m.value)}`}
                  />
                )
              })}
            </div>
          </div>
        ))}
        <div className="fo-wire-readout">
          {hover ? (
            <><b>{pm.info[hover.playerId]?.name ?? hover.playerId}</b> <span className="muted">to {lg.memberById[hover.memberId]?.name} · W{hover.week}{hover.bid ? ` · $${hover.bid}` : ''}</span> <b className={hover.value >= 0 ? 'pos' : 'neg'}>{signed(hover.value)}</b></>
          ) : <span className="muted">Hover or tap a dot. <span className="fo-key best" /> best adds <span className="fo-key worst" /> worst moves</span>}
        </div>
      </div>
    </Card>
  )
}

function Moneyball({ view, member }: { view: string; member: string }) {
  const lg = useLeague()
  const all = managementCached(lg)
  const rows: Row[] = view === 'All-Time' ? managementCareer(all) : all.filter((r) => r.season === Number(view))
  const data = rows.map((r) => ({ x: Math.round(r.faabPct), y: Math.round(r.waiverValue), id: r.memberId, name: lg.memberById[r.memberId]?.name ?? r.memberId }))
  const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0 }
  const mx = med(data.map((d) => d.x)), my = med(data.map((d) => d.y))
  const quad = (d: { x: number; y: number }) => (d.y >= my ? (d.x >= mx ? 'Smart spender' : 'Bargain hunter') : d.x >= mx ? 'Big spender' : 'Inactive')
  return (
    <Card title="FAAB Moneyball" sub={`Budget spent (x) against waiver value (y). Lines mark the league median.${view === 'All-Time' ? ' All-time: per-season averages.' : ''}`}>
      <div className="fo-moneyball">
        <span className="fo-quad tl">Bargain hunter</span>
        <span className="fo-quad tr">Smart spender</span>
        <span className="fo-quad bl">Inactive</span>
        <span className="fo-quad br">Big spender</span>
        <ResponsiveContainer width="100%" height={320}>
          <ScatterChart margin={{ top: 28, right: 20, bottom: 8, left: -8 }}>
            <CartesianGrid stroke="var(--grid)" />
            <XAxis type="number" dataKey="x" unit="%" stroke="var(--muted)" fontSize={11} domain={[Math.max(0, Math.floor((Math.min(...data.map((d) => d.x)) - 8) / 10) * 10), 100]} allowDataOverflow />
            <YAxis type="number" dataKey="y" stroke="var(--muted)" fontSize={11} domain={['auto', 'auto']} />
            <ZAxis range={[90, 90]} />
            <ReferenceLine x={mx} stroke="rgba(124,140,255,.45)" strokeDasharray="4 4" />
            <ReferenceLine y={my} stroke="rgba(124,140,255,.45)" strokeDasharray="4 4" />
            <Tooltip cursor={false} content={({ payload }) => payload?.[0] ? (
              <div className="chart-tip"><b>{payload[0].payload.name}</b><div>{payload[0].payload.x}% FAAB · {signed(payload[0].payload.y)} value</div><div className="muted">{quad(payload[0].payload)}</div></div>
            ) : null} />
            <Scatter data={data} isAnimationActive={false}
              shape={(p: { cx?: number; cy?: number; payload?: { id: string; name: string; x: number } }) => (
                <g opacity={member === 'ALL' || member === p.payload?.id ? 1 : 0.25}>
                  <circle cx={p.cx} cy={p.cy} r={7} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
                  <text x={(p.cx ?? 0) + ((p.payload?.x ?? 0) >= 90 ? -11 : 11)} y={(p.cy ?? 0) + 4} textAnchor={(p.payload?.x ?? 0) >= 90 ? 'end' : 'start'} fontSize={11} fill="var(--text-2)">{p.payload?.name}</text>
                </g>
              )} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

// ---------- Lineups ----------

function Lineups({ view, member }: { view: string; member: string }) {
  const lg = useLeague()
  const all = managementCached(lg)
  const rows: Row[] = (view === 'All-Time' ? managementCareer(all) : all.filter((r) => r.season === Number(view))).sort((a, b) => b.coachScore - a.coachScore)
  const lo = Math.min(...rows.map((r) => r.efficiency)), hi = Math.max(...rows.map((r) => r.efficiency))
  return (
    <>
      <Card title="Lineup Work" sub="Points started ÷ best possible lineup. Ranked by Coach Score.">
        <ol className="fo-list">
          {rows.map((r, i) => (
            <li key={r.memberId} className={`fo-list-row fo-lineup ${member !== 'ALL' && member !== r.memberId ? 'dim' : ''}`}>
              <span className="fo-rank">#{i + 1}</span>
              <div className="fo-list-main">
                <MemberLink id={r.memberId} />
                <div className="fo-eff"><span style={{ width: `${hi > lo ? 15 + 85 * ((r.efficiency - lo) / (hi - lo)) : 100}%` }} /></div>
                <div className="muted small">
                  {fmt(r.benchPts, 0)} bench pts{view === 'All-Time' ? '/season' : ''} · {r.perfectWeeks} perfect wks · <span className={r.lineupLosses ? 'neg' : ''}>{r.lineupLosses} lineup losses</span>
                </div>
              </div>
              <div className="fo-list-num">
                <b>{r.efficiency.toFixed(1)}%</b>
                <span className={`fo-grade sm ${gradeTone(r.coachScore)}`}>{letter(r.coachScore)}</span>
              </div>
            </li>
          ))}
        </ol>
      </Card>
      <Collapsed label="Full stats table">
        <ManagerTable view={view} />
      </Collapsed>
    </>
  )
}

function Collapsed({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="card">
      <button className="fo-trade-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : 'Show'} {label.toLowerCase()} <Icon name={open ? 'minus' : 'plus'} size={12} /></button>
      {open && <div style={{ marginTop: 12 }}>{children}</div>}
    </section>
  )
}
