import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLeague } from '../lib/data'
import { rivalries, type Rivalry } from '../lib/rivalry'
import { tenureOf } from '../lib/tenure'
import { RivalriesSection, RivalryMeter } from './Rivalries'
import { HistoricalMatchupsSection } from './HistoricalMatchups'
import { careers, fmt, headToHead, pct, record, type Game } from '../lib/stats'
import { Avatar, Card, MemberLink, Stat } from '../components/ui'
import { Icon } from '../components/Icon'
import { signed } from './History'
import { franchiseElo } from '../lib/elo'
import { teamColor } from '../lib/colors'
import type { CSSProperties } from 'react'

export default function Versus() {
  const lg = useLeague()
  const nav = useNavigate()
  const ids = careers(lg).map((r) => r.member.id)
  const name = (id: string) => lg.memberById[id]?.name ?? '?'
  const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => ({ a, b, h: headToHead(lg, a, b) }))).filter((p) => p.h.games.length)
  const margin = (g: Game) => Math.abs(g.aPts - g.bPts)
  const winner = (g: Game) => (g.aPts >= g.bPts ? [g.a, g.b, g.aPts, g.bPts] : [g.b, g.a, g.bPts, g.aPts]) as [string, string, number, number]
  const highest = [...lg.games].sort((x, y) => y.aPts + y.bPts - (x.aPts + x.bPts))[0]
  const blowout = [...lg.games].sort((x, y) => margin(y) - margin(x))[0]
  const closest = [...lg.games].sort((x, y) => margin(x) - margin(y))[0]
  const most = [...pairs].sort((x, y) => y.h.games.length - x.h.games.length)[0]
  const contested = [...pairs].filter((p) => p.h.games.length >= 3).sort((x, y) => Math.abs(x.h.w - x.h.l) - Math.abs(y.h.w - y.h.l) || y.h.games.length - x.h.games.length)[0]
  const lopsided = [...pairs].filter((p) => p.h.games.length >= 3).sort((x, y) => Math.abs(y.h.w - y.h.l) / y.h.games.length - Math.abs(x.h.w - x.h.l) / x.h.games.length)[0]
  const streak = [...pairs].sort((x, y) => Number(y.h.streak.slice(1)) - Number(x.h.streak.slice(1)))[0]
  const tightest = [...pairs].filter((p) => p.h.games.length >= 3).sort((x, y) => Math.abs(x.h.pf - x.h.pa) / x.h.games.length - Math.abs(y.h.pf - y.h.pa) / y.h.games.length)[0]

  const hl = (icon: string, title: string, who: string, detail: string, to?: string) => (
    <Link to={to ?? '#'} className="highlight">
      <span className="highlight-icon"><Icon name={icon} /></span>
      <div><div className="highlight-who">{who}</div><div className="highlight-title">{title}</div><div className="muted small">{detail}</div></div>
    </Link>
  )
  const gameLine = (g: Game) => { const [w, l, wp, lp] = winner(g); return { who: `${name(w)} def. ${name(l)}`, d: `${fmt(wp)} – ${fmt(lp)} · ${g.season} W${g.week}` } }
  const ownerOf = (p: typeof lopsided) => (p.h.w >= p.h.l ? [p.a, p.b, p.h.w, p.h.l] : [p.b, p.a, p.h.l, p.h.w]) as [string, string, number, number]

  return (
    <div className="page">
      <h1>League Versus</h1>
      <div className="highlights">
        {tightest && hl('swords', 'Closest long-running series', `${name(tightest.a)} vs ${name(tightest.b)}`, `${fmt(Math.abs(tightest.h.pf - tightest.h.pa) / tightest.h.games.length)} pts/game apart`, `/versus/${tightest.a}/${tightest.b}`)}
        {contested && hl('scale', 'Most contested', `${name(contested.a)} vs ${name(contested.b)}`, record(contested.h.w, contested.h.l, contested.h.t), `/versus/${contested.a}/${contested.b}`)}
        {streak && (() => { const s = streak.h.streak; const [w, l] = s[0] === 'W' ? [streak.a, streak.b] : [streak.b, streak.a]; return hl('flame', 'Longest active streak', name(w), `W${s.slice(1)} vs ${name(l)}`, `/versus/${w}/${l}`) })()}
        {highest && (() => { const x = gameLine(highest); return hl('rocket', 'Highest scoring game', x.who, `${x.d} · ${fmt(highest.aPts + highest.bPts)} combined`) })()}
        {blowout && (() => { const x = gameLine(blowout); return hl('bomb', 'Biggest blowout', x.who, `${x.d} (+${fmt(margin(blowout))})`) })()}
        {most && hl('repeat', 'Most matchups', `${name(most.a)} vs ${name(most.b)}`, `${most.h.games.length} meetings`, `/versus/${most.a}/${most.b}`)}
        {closest && (() => { const x = gameLine(closest); return hl('target', 'Closest game ever', x.who, `${x.d} (+${fmt(margin(closest))})`) })()}
        {lopsided && (() => { const [o, v, w, l] = ownerOf(lopsided); return hl('crown', 'Most lopsided rivalry', `${name(o)} owns ${name(v)}`, `${w}-${l} · ${((w / (w + l)) * 100).toFixed(1)}%`, `/versus/${o}/${v}`) })()}
      </div>

      <Card title="Head-to-Head Grid" sub="Each row is that member's record against the column. Click a cell for the full series. Includes playoff and consolation games.">
        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr><th>Member</th>{ids.map((id) => <th key={id} className="center" title={name(id)}><Avatar id={id} /></th>)}</tr>
            </thead>
            <tbody>
              {ids.map((a) => (
                <tr key={a}>
                  <td><MemberLink id={a} /></td>
                  {ids.map((b) => {
                    if (a === b) return <td key={b} className="center muted">—</td>
                    const h = headToHead(lg, a, b)
                    if (!h.games.length) return <td key={b} className="center muted">·</td>
                    const r = h.w / (h.w + h.l + h.t)
                    return (
                      <td key={b} className="center h2h-cell" style={{ background: `color-mix(in srgb, ${r >= 0.5 ? 'var(--pos)' : 'var(--neg)'} ${Math.round(Math.abs(r - 0.5) * 120)}%, transparent)` }}
                        title={`${name(a)} vs ${name(b)}: ${record(h.w, h.l, h.t)}, ${fmt(h.pf)}–${fmt(h.pa)}`} onClick={() => nav(`/versus/${a}/${b}`)}>
                        {record(h.w, h.l, h.t)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <RivalriesSection />
      <HistoricalMatchupsSection />
    </div>
  )
}

export function VersusDetail() {
  const lg = useLeague()
  const nav = useNavigate()
  const { a, b } = useParams() as { a: string; b: string }
  const h = headToHead(lg, a, b)
  const name = (id: string) => lg.memberById[id]?.name ?? '?'
  const ids = careers(lg).map((r) => r.member.id)
  const reg = h.games.filter((g) => !g.playoff)
  const po = h.games.filter((g) => g.playoff)
  const sub = (gs: Game[]) => { const w = gs.filter((g) => g.aPts > g.bPts).length, l = gs.filter((g) => g.aPts < g.bPts).length; return record(w, l, gs.length - w - l) }
  const biggest = [...h.games].sort((x, y) => Math.abs(y.aPts - y.bPts) - Math.abs(x.aPts - x.bPts))[0]
  const mine = (r: Rivalry) => (r.a === a && r.b === b) || (r.a === b && r.b === a)
  const all = rivalries(lg).filter((r) => !r.archived)
  const rank = all.findIndex(mine) + 1
  const riv = all[rank - 1]
  // Earlier series between these franchises, under managers who have since left (oriented a vs b).
  const archived = rivalries(lg).filter((r) => r.archived && mine(r)).map((r) => {
    const flip = r.a !== a
    const gs = lg.games.filter((g) => (g.a === a && g.b === b) || (g.a === b && g.b === a))
      .filter((g) => tenureOf(lg, g.season, r.a) === r.aMgr && tenureOf(lg, g.season, r.b) === r.bMgr)
      .map((g) => (g.a === a ? g : { ...g, a: g.b, b: g.a, aPts: g.bPts, bPts: g.aPts }))
    return { r, aName: flip ? r.bMgr.name : r.aMgr.name, bName: flip ? r.aMgr.name : r.bMgr.name, w: flip ? r.bW : r.aW, l: flip ? r.aW : r.bW, gs }
  }).sort((x, y) => (y.r.last?.season ?? 0) - (x.r.last?.season ?? 0))
  const pick = (side: 'a' | 'b', v: string) => nav(side === 'a' ? `/versus/${v}/${b}` : `/versus/${a}/${v}`)
  return (
    <div className="page">
      <div className="page-head">
        <h1>Head to Head</h1>
        <div className="row">
          <select value={a} onChange={(e) => pick('a', e.target.value)}>{ids.filter((i) => i !== b).map((i) => <option key={i} value={i}>{name(i)}</option>)}</select>
          <span className="muted">vs</span>
          <select value={b} onChange={(e) => pick('b', e.target.value)}>{ids.filter((i) => i !== a).map((i) => <option key={i} value={i}>{name(i)}</option>)}</select>
        </div>
      </div>
      <TaleOfTheTape key={`${a}-${b}`} a={a} b={b} />
      {riv && (
        <Card title={`Rivalry intensity · ${fmt(riv.score, 0)} / 100`} sub={`#${rank} of ${all.length} pairings`} right={<span>{riv.tags.map((x) => <span key={x} className="pill">{x}</span>)}</span>}>
          <RivalryMeter r={riv} />
        </Card>
      )}
      {h.games.length === 0 ? <p className="muted">{archived.length ? 'The current managers haven\'t played yet.' : 'These two have never played.'}</p> : (
        <>
          <div className="stat-grid">
            <Stat label="Regular season" value={sub(reg)} />
            <Stat label="Playoffs / consolation" value={po.length ? sub(po) : '—'} />
            <Stat label={`${name(a)} win %`} value={pct(h.w, h.l, h.t)} />
            <Stat label={`${name(a)} avg pts`} value={fmt(h.pf / h.games.length)} />
            <Stat label={`${name(b)} avg pts`} value={fmt(h.pa / h.games.length)} />
            <Stat label="Current streak" value={`${h.streak[0] === 'W' ? name(a) : name(b)} ${h.streak[0] === 'T' ? 'T' : 'W'}${h.streak.slice(1)}`} />
            {biggest && <Stat label="Biggest margin" value={`${signed(biggest.aPts - biggest.bPts)}`} />}
          </div>
          <Card title="Every Meeting">
            <div className="table-wrap">
              <table>
                <thead><tr><th>Season</th><th>Week</th><th>Type</th><th>Winner</th><th className="right">Score</th><th className="right">Margin</th></tr></thead>
                <tbody>
                  {[...h.games].reverse().map((g) => {
                    const aw = g.aPts > g.bPts
                    return (
                      <tr key={`${g.season}-${g.week}`}>
                        <td><Link to={`/season/${g.season}`}>{g.season}</Link></td>
                        <td>{g.week}</td>
                        <td>{g.bracket === 'winners' ? <span className="pill">Playoffs</span> : g.bracket === 'losers' ? <span className="pill">Consolation</span> : 'Regular'}</td>
                        <td><MemberLink id={aw ? a : b} /></td>
                        <td className="right">{fmt(g.aPts)} – {fmt(g.bPts)}</td>
                        <td className={`right ${aw ? 'pos' : 'neg'}`}>{signed(g.aPts - g.bPts)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      {archived.length > 0 && (
        <Card title="Archived series" sub="Meetings under earlier managers. They don't count toward the current head-to-head." right={<span id="archived" />}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Series</th><th className="right">Record</th><th>Season</th><th>Week</th><th>Winner</th><th className="right">Score</th></tr></thead>
              <tbody>
                {archived.flatMap((x) => x.gs.map((g, i) => (
                  <tr key={`${g.season}-${g.week}`}>
                    <td>{i === 0 ? <b>{x.aName} vs {x.bName}</b> : null}</td>
                    <td className="right">{i === 0 ? record(x.w, x.l, x.r.ties) : null}</td>
                    <td><Link to={`/season/${g.season}`}>{g.season}</Link></td>
                    <td>{g.week}</td>
                    <td>{g.aPts > g.bPts ? x.aName : g.bPts > g.aPts ? x.bName : 'Tie'}</td>
                    <td className="right">{fmt(g.aPts)} – {fmt(g.bPts)}</td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}

/** Fight-card intro: both managers slide in, then stat bars fill toward each other. */
function TaleOfTheTape({ a, b }: { a: string; b: string }) {
  const lg = useLeague()
  const h = headToHead(lg, a, b)
  const cr = Object.fromEntries(careers(lg).map((r) => [r.member.id, r]))
  const elo = franchiseElo(lg).current
  const n = h.games.length
  const big = (side: 'a' | 'b') => Math.max(0, ...h.games.map((g) => (side === 'a' ? g.aPts - g.bPts : g.bPts - g.aPts)))
  const wp = (id: string) => { const r = cr[id]; return r ? r.wins / (r.wins + r.losses + r.ties || 1) : 0 }
  const ppg = (id: string) => { const r = cr[id]; return r ? r.pf / (r.games || 1) : 0 }
  const rows: { label: string; av: number; bv: number; show: (v: number) => string }[] = [
    ...(n ? [
      { label: 'Head-to-head wins', av: h.w, bv: h.l, show: (v: number) => String(v) },
      { label: 'Avg points in series', av: h.pf / n, bv: h.pa / n, show: (v: number) => fmt(v) },
      { label: 'Biggest win in series', av: big('a'), bv: big('b'), show: (v: number) => (v ? `+${fmt(v)}` : '—') },
    ] : []),
    { label: 'Championships', av: cr[a]?.titles ?? 0, bv: cr[b]?.titles ?? 0, show: (v: number) => String(v) },
    { label: 'Career win %', av: wp(a), bv: wp(b), show: (v: number) => `${fmt(v * 100, 1)}%` },
    { label: 'Career points per game', av: ppg(a), bv: ppg(b), show: (v: number) => fmt(v) },
    { label: 'Current Elo', av: elo[a] ?? 0, bv: elo[b] ?? 0, show: (v: number) => (v ? v.toLocaleString() : '—') },
  ]
  const name = (id: string) => lg.memberById[id]?.name ?? '?'
  const rec = (id: string) => { const r = cr[id]; return r ? record(r.wins, r.losses, r.ties) : '' }
  return (
    <section className="tape" style={{ '--ca': teamColor(a), '--cb': teamColor(b) } as CSSProperties}>
      <div className="tape-fighters">
        <Link to={`/member/${a}`} className="tape-side a"><Avatar id={a} size={76} /><b>{name(a)}</b><small>{rec(a)} career</small></Link>
        <div className="tape-center">
          <span className="tape-vs">VS</span>
          <div className="tape-num">{n ? record(h.w, h.l, h.t) : '0-0'}</div>
          <small>{n} {n === 1 ? 'meeting' : 'meetings'}</small>
        </div>
        <Link to={`/member/${b}`} className="tape-side b"><Avatar id={b} size={76} /><b>{name(b)}</b><small>{rec(b)} career</small></Link>
      </div>
      <div className="tape-rows">
        {rows.map((r, i) => {
          const tot = r.av + r.bv
          const aw = tot ? (r.av / tot) * 100 : 50, bw = tot ? (r.bv / tot) * 100 : 50
          return (
            <div key={r.label} className="tape-row" style={{ '--i': i } as CSSProperties}>
              <b className={`tape-val ${r.av > r.bv ? 'lead' : ''}`}>{r.show(r.av)}</b>
              <div className="tape-track">
                <span className="tape-label">{r.label}</span>
                <div className="tape-bars">
                  <i className={`a ${r.av > r.bv ? 'lead' : ''}`} style={{ width: `calc(${aw}% - 2px)` }} />
                  <i className={`b ${r.bv > r.av ? 'lead' : ''}`} style={{ width: `calc(${bw}% - 2px)` }} />
                </div>
              </div>
              <b className={`tape-val right ${r.bv > r.av ? 'lead' : ''}`}>{r.show(r.bv)}</b>
            </div>
          )
        })}
      </div>
    </section>
  )
}
