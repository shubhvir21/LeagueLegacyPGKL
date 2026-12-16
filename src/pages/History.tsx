import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useLeague } from '../lib/data'
import { careers, fmt, pct, record, type CareerRow, type League, type Season, type TeamSeason } from '../lib/stats'
import { Avatar, Card, MemberLink, Table, Tabs, Tip, Trophies, TIPS, type Col } from '../components/ui'
import { teamRankings, type TeamRank } from '../lib/teamRank'
import { isCurrentTenure, tenureOf } from '../lib/tenure'

export const PALETTE = ['#7c8cff', '#3ddc97', '#f2c35b', '#ff7a8a', '#a78bfa', '#5ec8f2', '#ff9f5a', '#c6e66b', '#f0abfc', '#8a93a6', '#4fd1c5', '#e8b4b8']

const STANDINGS_TABS = ['All-Time', 'Playoffs', 'Advanced'] as const
const SEASON_TABS = ['Champions', 'Chumpions'] as const
const METRICS = {
  'Season Score': { get: (t: TeamSeason) => t.seasonScore, reversed: false },
  'Points Share': { get: (t: TeamSeason) => +t.pointsShare.toFixed(2), reversed: false },
  'Final Rank': { get: (t: TeamSeason) => t.finalRank ?? t.regRank, reversed: true },
  'Coach Score': { get: (t: TeamSeason) => (t.coachScore != null ? +t.coachScore.toFixed(1) : null), reversed: false },
  'Strength of Schedule': { get: (t: TeamSeason) => +t.sos.toFixed(2), reversed: false },
  Luck: { get: (t: TeamSeason) => +t.luck.toFixed(2), reversed: false },
} as const
type Metric = keyof typeof METRICS

export default function History() {
  const lg = useLeague()
  const [archived, setArchived] = useState(false)
  const [trendArchived, setTrendArchived] = useState(false)
  // Records follow the manager: past managers get their own archived rows, hidden by default.
  const all = careers(lg, { byManager: true })
  const rows = all.filter((r) => archived || !r.archived)
  const [tab, setTab] = useState<(typeof STANDINGS_TABS)[number]>('All-Time')
  const [seasonTab, setSeasonTab] = useState<(typeof SEASON_TABS)[number]>('Champions')
  const [metric, setMetric] = useState<Metric>('Season Score')
  const winPct = (w: number, l: number, t = 0) => (w + t / 2) / (w + l + t || 1)
  // Each tab has its own standings order, locked to each member: sorting by another column
  // reorders the rows but every member keeps their standings number.
  const ORDER: Record<typeof tab, { sort: (a: CareerRow, b: CareerRow) => number; tip: string }> = {
    'All-Time': {
      sort: (a, b) => winPct(b.wins, b.losses, b.ties) - winPct(a.wins, a.losses, a.ties) || b.wins - a.wins || b.pf - a.pf,
      tip: 'All-time standings rank: win %, then wins, then points.',
    },
    Playoffs: {
      sort: (a, b) => winPct(b.playoffW, b.playoffL) - winPct(a.playoffW, a.playoffL) || (b.playoffW + b.playoffL) - (a.playoffW + a.playoffL) || b.titles - a.titles,
      tip: 'Playoff rank: playoff win %, then most playoff games played, then titles.',
    },
    Advanced: { sort: (a, b) => b.avgScore - a.avgScore, tip: 'Advanced rank: average season score.' },
  }
    // Only active managers are ranked; archived rows show a dash and sort to the bottom.
  const standing: Record<string, number> = Object.fromEntries([...rows].filter((r) => !r.archived).sort(ORDER[tab].sort).map((r, i) => [r.key, i + 1]))
  const base: Col<CareerRow>[] = [
    { key: 'rank', label: '#', render: (r) => (r.archived ? <span className="muted">–</span> : <b>{standing[r.key]}</b>), sort: (r) => -(standing[r.key] ?? 999), tip: `${ORDER[tab].tip} It stays with each member when you sort by another column.` },
    { key: 'team', label: 'Member', render: (r) => (r.archived
      ? <span><Link to={`/member/${r.member.id}`} className="member-link"><span>{r.member.name}</span></Link> <span className="muted small">left {r.left}</span></span>
      : <MemberLink id={r.member.id} />), sort: (r) => r.member.name.toLowerCase() },
  ]
  const cols: Record<typeof tab, Col<CareerRow>[]> = {
    'All-Time': [
      ...base,
      { key: 'rec', label: 'Record', render: (r) => record(r.wins, r.losses, r.ties), sort: (r) => r.wins - r.losses / 1000, tip: TIPS.median },
      { key: 'pct', label: 'Win %', render: (r) => pct(r.wins, r.losses, r.ties), sort: (r) => winPct(r.wins, r.losses, r.ties) },
      { key: 'ap', label: 'All-Play', render: (r) => record(r.apW, r.apL, r.apT), sort: (r) => r.apW - r.apL / 1000, tip: TIPS.allPlay },
      { key: 'appct', label: 'All-Play %', render: (r) => pct(r.apW, r.apL, r.apT), sort: (r) => winPct(r.apW, r.apL, r.apT) },
      { key: 'elo', label: 'Elo', render: (r) => <b>{r.elo}</b>, sort: (r) => r.elo, tip: TIPS.elo },
      { key: 'troph', label: 'Trophies', render: (r) => <Trophies gold={r.titles} silver={r.seconds} bronze={r.thirds} />, sort: (r) => r.titles * 100 + r.seconds * 10 + r.thirds },
    ],
    Playoffs: [
      ...base,
      { key: 'apps', label: 'Appearances', render: (r) => r.playoffs, sort: (r) => r.playoffs },
      { key: 'prec', label: 'Playoff Record', render: (r) => record(r.playoffW, r.playoffL), sort: (r) => r.playoffW - r.playoffL / 1000, tip: 'Winners-bracket games, excluding the 5th-place game.' },
      { key: 'ppct', label: 'Playoff Win %', render: (r) => pct(r.playoffW, r.playoffL), sort: (r) => winPct(r.playoffW, r.playoffL) },
      { key: 'titles', label: 'Titles', render: (r) => r.titles, sort: (r) => r.titles },
      { key: 'finals', label: 'Finals', render: (r) => r.titles + r.seconds, sort: (r) => r.titles + r.seconds },
      { key: 'avgf', label: 'Avg Finish', render: (r) => (r.avgFinish != null ? r.avgFinish.toFixed(1) : '—'), sort: (r) => r.avgFinish ?? 99, tip: 'Lower is better.' },
    ],
    Advanced: [
      ...base,
      { key: 'pf', label: 'Points For', render: (r) => fmt(r.pf), sort: (r) => r.pf, align: 'right' },
      { key: 'ppg', label: 'PPG', render: (r) => fmt(r.pf / (r.games || 1)), sort: (r) => r.pf / (r.games || 1), align: 'right' },
      { key: 'pa', label: 'Points Against', render: (r) => fmt(r.pa), sort: (r) => r.pa, align: 'right' },
      { key: 'papg', label: 'Opp PPG', render: (r) => fmt(r.pa / (r.games || 1)), sort: (r) => r.pa / (r.games || 1), align: 'right' },
      { key: 'diff', label: 'Diff / G', render: (r) => signed((r.pf - r.pa) / (r.games || 1)), sort: (r) => (r.pf - r.pa) / (r.games || 1), align: 'right' },
      { key: 'score', label: 'Avg Season Score', render: (r) => r.avgScore.toFixed(1), sort: (r) => r.avgScore, tip: TIPS.score, align: 'right' },
    ],
  }

  return (
    <div className="page">
      <h1>League History</h1>
      <Card
        title="Standings"
        sub="Every manager's all-time numbers, counting only their own seasons. Click a column header to sort; click again to flip high/low."
        right={all.some((r) => r.archived) && (
          <label className="muted small" style={{ display: 'inline-flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
            <input type="checkbox" checked={archived} onChange={(ev) => setArchived(ev.target.checked)} />Archived managers
          </label>
        )}
      >
        <Tabs tabs={STANDINGS_TABS} value={tab} onChange={setTab} />
        <Table key={tab} rows={rows} cols={cols[tab]} initialSort="rank" rowKey={(r) => r.key} rowStyle={(r) => (r.archived ? { opacity: 0.6 } : undefined)} />
      </Card>

      <TeamRankings lg={lg} />

      <Card
        title="Trends"
        sub="How each member has trended season over season."
        right={
          <span className="trend-controls">
            {all.some((r) => r.archived) && (
              <label className="muted small" style={{ display: 'inline-flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={trendArchived} onChange={(ev) => setTrendArchived(ev.target.checked)} />Archived managers
              </label>
            )}
            <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
              {Object.keys(METRICS).map((m) => <option key={m}>{m}</option>)}
            </select>
          </span>
        }
      >
        <TrendChart lg={lg} metric={metric} showPast={trendArchived} />
      </Card>

      <Card title="Season by Season" sub="Champions and leaders for every season.">
        <Tabs tabs={SEASON_TABS} value={seasonTab} onChange={setSeasonTab} />
        <SeasonTable lg={lg} mode={seasonTab} />
      </Card>

    </div>
  )
}

function SeasonTable({ lg, mode }: { lg: League; mode: 'Champions' | 'Chumpions' }) {
  const awards = (pick: (ts: TeamSeason[]) => TeamSeason | undefined) => (s: Season) => pick(s.teamSeasons)?.memberId ?? null
  const maxBy = (f: (t: TeamSeason) => number) => (ts: TeamSeason[]) => [...ts].sort((a, b) => f(b) - f(a))[0]
  const minBy = (f: (t: TeamSeason) => number) => (ts: TeamSeason[]) => [...ts].sort((a, b) => f(a) - f(b))[0]
  const champCols = [
    { label: 'Champion', get: awards((ts) => ts.find((t) => t.finalRank === 1)) },
    { label: 'Runner-up', get: awards((ts) => ts.find((t) => t.finalRank === 2)) },
    { label: 'Third', get: awards((ts) => ts.find((t) => t.finalRank === 3)) },
    { label: 'Reg.', get: awards((ts) => ts.find((t) => t.regRank === 1)) },
    { label: 'Points Leader', get: awards(maxBy((t) => t.pf)) },
    { label: 'All-Play Leader', get: awards(maxBy((t) => t.apW)) },
  ]
  const chumpCols = [
    { label: 'Reg. Season Last', get: awards((ts) => ts.find((t) => t.regRank === ts.length)) },
    { label: 'Toilet Bowl Loser', get: (s: Season) => s.toiletBowlLoser },
    { label: 'Fewest Points', get: awards(minBy((t) => t.pf)) },
    { label: 'Worst All-Play', get: awards(minBy((t) => t.apW)) },
    { label: 'Most Points Against', get: awards(maxBy((t) => t.pa)) },
    { label: 'Unluckiest', get: awards(minBy((t) => t.luck)) },
  ]
  const cols = mode === 'Champions' ? champCols : chumpCols
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Season</th>{cols.map((c) => <th key={c.label}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {lg.seasons.map((s) => (
            <tr key={s.year}>
              <td><Link to={`/season/${s.year}`}><b>{s.year}</b></Link>{!s.complete && <span className="pill">in progress</span>}</td>
              {cols.map((c) => {
                const id = c.get(s)
                const placement = ['Champion', 'Runner-up', 'Third', 'Toilet Bowl Loser'].includes(c.label)
                return <td key={c.label}>{placement && !s.complete ? <span className="muted">—</span> : <SeasonManager lg={lg} year={s.year} id={id} />}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Trend board: one row per manager, one column per season, each cell colored by where it ranked that season. */
function TrendChart({ lg, metric, showPast }: { lg: League; metric: Metric; showPast: boolean }) {
  const { get, reversed } = METRICS[metric]
  const lowGood = reversed || metric === 'Strength of Schedule' // rank 1 and an easy schedule are the good ends
  const years = [...lg.seasons].reverse()
  const keyOf = (t: TeamSeason) => (isCurrentTenure(lg, t.season, t.memberId) ? t.memberId : `${t.memberId}|${tenureOf(lg, t.season, t.memberId)?.managerId}`)
  const rows = new Map<string, { fid: string; name: string; past: boolean; cells: Record<number, { v: number; rank: number; n: number }> }>()
  for (const s of years) {
    const vals = s.teamSeasons.map((t) => ({ t, v: get(t) })).filter((x): x is { t: TeamSeason; v: number } => x.v != null)
    for (const { t, v } of vals) {
      const k = keyOf(t)
      if (!rows.has(k)) rows.set(k, { fid: t.memberId, name: managerName(lg, t) ?? t.teamName, past: k !== t.memberId, cells: {} })
      const rank = 1 + vals.filter((o) => (lowGood ? o.v < v : o.v > v)).length
      rows.get(k)!.cells[s.year] = { v, rank, n: vals.length }
    }
  }
  if (years.length < 2) return <p className="muted">Trends appear once there are two or more seasons.</p>
  const shown = years.filter((s) => [...rows.values()].some((r) => r.cells[s.year]))
  const last = shown.at(-1)!.year
  // Current managers first, best in the latest season on top; past managers after.
  const sorted = [...rows.values()].filter((r) => showPast || !r.past).sort((a, b) => Number(a.past) - Number(b.past) || (a.cells[last]?.rank ?? 99) - (b.cells[last]?.rank ?? 99))
  const show = (v: number) => (metric === 'Final Rank' ? ordinal(v) : metric === 'Points Share' ? `${fmt(v, 1)}%` : metric === 'Luck' ? signed(v) : fmt(v, metric === 'Season Score' || metric === 'Coach Score' ? 1 : 1))
  // 0 = best in the season, 1 = worst; mapped onto a red → neutral → green scale.
  const heat = (c: { rank: number; n: number }) => {
    const x = c.n > 1 ? (c.rank - 1) / (c.n - 1) : 0.5
    const hue = 140 - x * 140 // 140 green → 0 red
    const a = 0.1 + Math.abs(x - 0.5) * 0.5
    return { background: `hsla(${hue}, 65%, 50%, ${a})`, borderColor: `hsla(${hue}, 65%, 55%, ${a + 0.15})` }
  }
  return (
    <div className="trend-board" style={{ '--cols': shown.length } as CSSProperties}>
      <div className="trend-row trend-head">
        <span className="trend-who" />
        {shown.map((s) => <span key={s.year} className="trend-year">{s.year}{!s.complete && <small>so far</small>}</span>)}
        <span className="trend-delta">Trend</span>
      </div>
      {sorted.map((r) => {
        const have = shown.filter((s) => r.cells[s.year])
        const a = have.at(-2) && r.cells[have.at(-2)!.year], b = have.at(-1) && r.cells[have.at(-1)!.year]
        const move = a && b ? a.rank - b.rank : 0 // positive = climbed
        return (
          <div key={r.fid + r.name} className={`trend-row ${r.past ? 'past' : ''}`}>
            <Link to={`/member/${r.fid}`} className="trend-who">
              {r.past ? <span className="avatar avatar-fallback" style={{ width: 24, height: 24, fontSize: 9.6 }}>{r.name.slice(0, 2).toUpperCase()}</span> : <Avatar id={r.fid} />}
              <span>{r.name}{r.past && <small> (past)</small>}</span>
            </Link>
            {shown.map((s) => {
              const c = r.cells[s.year]
              return c
                ? <span key={s.year} className="trend-cell" style={heat(c)} title={`${s.year}: ${show(c.v)} · ${ordinal(c.rank)} of ${c.n}`}><b>{show(c.v)}</b>{metric !== 'Final Rank' && <small>{ordinal(c.rank)}</small>}</span>
                : <span key={s.year} className="trend-cell empty">—</span>
            })}
            <span className={`trend-delta ${move > 0 ? 'up' : move < 0 ? 'down' : ''}`} title={a && b ? `${ordinal(a.rank)} → ${ordinal(b.rank)} in the league` : undefined}>
              {a && b ? (move > 0 ? `▲ ${move}` : move < 0 ? `▼ ${-move}` : '—') : ''}
            </span>
          </div>
        )
      })}
      <p className="muted small trend-key">Color shows where each team ranked among that season's teams: green best, red worst. Trend compares the last two seasons.{!showPast && ' Ranks count every team that season, archived managers included.'}</p>
    </div>
  )
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`

export function seasonRange(years: number[]) {
  const parts: string[] = []
  let start = years[0], prev = years[0]
  for (const y of [...years.slice(1), NaN]) {
    if (y === prev + 1) { prev = y; continue }
    parts.push(start === prev ? `${start}` : `${start}–${prev}`)
    start = prev = y
  }
  return parts.join(', ')
}

export const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n)

const RANK_TIP = 'Legacy Score (0–100). Dominance 40% (PPG and avg margin incl. playoffs, all-play %) · Finish 25% (1st 100, 2nd 80, 3rd 65 … last 0) · Consistency 15% (weekly floor, median-beat rate) · Regular Season 20% (seed and win %). Everything except Finish is compared against teams from the same season, where 70 = average and about 95 = top 10%.'

function Meter({ v }: { v: number }) {
  return (
    <span className="meter" title={`${v}/100`}>
      <span className="meter-track"><span className="meter-bar" style={{ width: `${v}%`, background: v >= 60 ? 'var(--pos)' : v <= 40 ? 'var(--neg)' : 'var(--accent)' }} /></span>
      <span className="meter-num">{v}</span>
    </span>
  )
}

function TeamRankings({ lg }: { lg: League }) {
  const all = teamRankings(lg)
  const [view, setView] = useState<'Best 15' | 'Worst 15'>('Best 15')
  const rows = view === 'Best 15' ? all.slice(0, 15) : [...all].reverse().slice(0, 15)
  const place = new Map(all.map((r, i) => [r, i + 1]))
  const cols: Col<TeamRank>[] = [
    { key: 'rk', label: '#', render: (r) => <b>{place.get(r)}</b>, sort: (r) => -place.get(r)! },
    {
      key: 'team', label: 'Team', sort: (r) => r.t.teamName.toLowerCase(),
      render: (r) => (
        <Link to={`/season/${r.t.season}/team/${r.t.memberId}`} className="member-link">
          {isCurrentTenure(lg, r.t.season, r.t.memberId) ? <Avatar id={r.t.memberId} /> : <span className="avatar avatar-fallback" style={{ width: 24, height: 24, fontSize: 9.6 }}>{(managerName(lg, r.t) ?? '?').slice(0, 2).toUpperCase()}</span>}
          <span className="rank-team">{r.t.teamName}<span className="muted small">{managerName(lg, r.t)}</span></span>
        </Link>
      ),
    },
    { key: 'yr', label: 'Season', render: (r) => r.t.season, sort: (r) => r.t.season },
    { key: 'fin', label: 'Place', render: (r) => <RankFinish r={r} lg={lg} />, sort: (r) => -(r.t.finalRank ?? 99) },
    { key: 'rec', label: 'Record', render: (r) => record(r.t.wins, r.t.losses, r.t.ties), sort: (r) => r.t.wins - r.t.losses / 1000 },
    { key: 'ppg', label: 'PPG', render: (r) => fmt(r.ppg), sort: (r) => r.ppg, align: 'right' },
    { key: 'fin2', label: 'Finish', render: (r) => <Meter v={Math.round(r.finish)} />, sort: (r) => r.finish, tip: '25% · Final finish: 100 / 80 / 65 / 52 / 42 / 33 / 24 / 15 / 7 / 0.' },
    { key: 'reg', label: 'Reg.', render: (r) => <Meter v={Math.round(r.regular)} />, sort: (r) => r.regular, tip: 'Regular Season · 20% · Regular-season seed and win %.' },
    { key: 'dom', label: 'Dom.', render: (r) => <Meter v={Math.round(r.dominance)} />, sort: (r) => r.dominance, tip: 'Dominance · 40% · Points per game and average margin (playoffs included), all-play win %.' },
    { key: 'con', label: 'Cons.', render: (r) => <Meter v={Math.round(r.consistency)} />, sort: (r) => r.consistency, tip: 'Consistency · 15% · Weekly scoring floor and median-beat rate.' },
    { key: 'score', label: 'Score', render: (r) => <span className="legacy-score">{r.score.toFixed(1)}</span>, sort: (r) => r.score, align: 'right', tip: RANK_TIP },
  ]
  return (
    <Card title="Team Rankings" sub={`The best and worst single-season teams in league history (${all.length} completed team-seasons). Click a column to sort.`}>
      <Tabs tabs={['Best 15', 'Worst 15'] as const} value={view} onChange={setView} />
      <div className="team-rankings">
        <Table key={view} rows={rows} cols={cols} initialSort="score" initialAsc={view === 'Worst 15'} rowKey={(r) => `${r.t.season}-${r.t.memberId}`} />
      </div>
      {all.length < 30 && <p className="muted small" style={{ marginTop: 12 }}>With {all.length} completed team-seasons so far, the two lists overlap. They’ll separate as more seasons finish.</p>}
    </Card>
  )
}

function RankFinish({ r, lg }: { r: TeamRank; lg: League }) {
  const s = lg.seasons.find((x) => x.year === r.t.season)!
  const f = r.t.finalRank!
  const cls = f === 1 ? 'gold' : f === 2 ? 'silver' : f === 3 ? 'bronze' : ''
  return <span className={`rank ${cls}`}>{s.toiletBowlLoser === r.t.memberId ? 'Toilet' : f}</span>
}

/** Who actually ran the team that season (a past manager, not the franchise's current one). */
const managerName = (lg: League, t: TeamSeason) =>
  isCurrentTenure(lg, t.season, t.memberId) ? lg.memberById[t.memberId]?.name : tenureOf(lg, t.season, t.memberId)?.name ?? lg.memberById[t.memberId]?.name

/** A member link that names whoever ran the franchise that season, past managers included. */
function SeasonManager({ lg, year, id }: { lg: League; year: number; id: string | null }) {
  if (!id || isCurrentTenure(lg, year, id)) return <MemberLink id={id} />
  const name = tenureOf(lg, year, id)?.name ?? lg.memberById[id]?.name ?? 'Unknown'
  return (
    <Link to={`/member/${id}`} className="member-link">
      <span className="avatar avatar-fallback" style={{ width: 24, height: 24, fontSize: 9.6 }}>{name.slice(0, 2).toUpperCase()}</span>
      <span>{name}</span>
    </Link>
  )
}
