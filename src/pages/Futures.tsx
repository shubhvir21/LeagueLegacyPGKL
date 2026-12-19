import { useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useLeague } from '../lib/data'
import { american, nextRefresh, publishedFutures, type FutureTeam, type TitleRace } from '../lib/futures'
import { Avatar, Card, MemberLink } from '../components/ui'
import { PlayerLink } from '../components/PlayerLink'
import { teamColor } from '../lib/colors'

const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`

export default function Futures() {
  const lg = useLeague()
  const all = useMemo(() => publishedFutures(lg), [lg])
  const [sel, setSel] = useState<number | null>(null)
  const at = sel == null || sel >= all.length ? all.length - 1 : sel
  const f = all[at]
  const prev = at > 0 ? all[at - 1] : null
  const latest = at === all.length - 1
  if (!f) return <div className="page"><h1>Futures</h1><p className="muted">No season to project from yet.</p></div>
  const [y1, y2] = f.years
  const pv = (k: number) => f.curve.A * Math.exp(-k / f.curve.tau) + f.curve.C
  // Display scale: 1.01 = 100.
  const idx = (v: number) => (v * 100) / pv(1)
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Futures</h1>
          <p className="muted">Title odds for the next two seasons, from keepers, draft-pick equity and franchise Elo. No vig: the implied odds add up to 100%.</p>
          <p className="muted small">
            {f.asOf ? <>{latest ? 'Lines set' : 'Showing lines from'} {day(f.asOf)}{latest ? <> · next update {nextRefresh(new Date()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })} (lines and keepers refresh on the 1st and 15th, and when a draft rolls the board forward)</> : null}</> : 'Live lines (not yet published)'}
            {f.marketAsOf ? <> · Sleeper ADP as of {day(f.marketAsOf)}</> : ' · no ADP yet for next season'}
            {prev?.asOf ? <> · arrows show movement since {day(prev.asOf)}</> : null}
          </p>
          {all.length > 1 && (
            <div className="futures-history">
              <input type="range" min={0} max={all.length - 1} value={at} className="odds-range" onChange={(e) => setSel(Number(e.target.value))} aria-label="Published lines" />
              <div className="odds-ticks" aria-hidden>
                {all.map((s, k) => (
                  <button key={k} type="button" tabIndex={-1} className={`odds-tick${k === at ? ' on' : ''}${all.length > 12 && k % 2 && k !== at && k !== all.length - 1 ? ' minor' : ''}`}
                    style={{ left: `calc(8px + (100% - 16px) * ${k / (all.length - 1)})` }} onClick={() => setSel(k)}>
                    {s.asOf ? new Date(s.asOf).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'Now'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="futures-boards">
        {f.years.map((y) => <Board key={y} year={y} teams={f.teams} prev={prev?.years.includes(y) ? prev.teams : null} />)}
      </div>

      <h2 className="futures-section">Title Races</h2>
      <div className="futures-boards">
        {f.races.map((r) => <RaceBoard key={r.target} race={r} />)}
      </div>

      <Card title="What's behind the odds" sub={`Projected strength in points per game against an average team. Keepers: the pair with the most projected ${y1} value over the pick they cost (proj = projected season value over replacement, + = value over that pick). Picks: every ${y1} pick held as round.spot, expected from the original owner's finish (traded-in picks show whose they were; crossed-out numbers are own picks traded away). Values on a scale where 1.01 = 100.`}>
        <div className="table-wrap">
          <table className="futures-table">
            <thead>
              <tr>
                <th>Team</th>
                <th className="right">Elo</th>
                <th>{y1} keepers</th>
                <th>{y1} picks</th>
                <th className="right">Pick equity</th>
                <th className="right">{y1}: skill · keepers · picks = total</th>
                <th className="right">{y2}: skill · keepers · picks = total</th>
              </tr>
            </thead>
            <tbody>
              {[...f.teams].sort((a, b) => b.title[y1] - a.title[y1]).map((t) => (
                <tr key={t.memberId}>
                  <td><MemberLink id={t.memberId} /></td>
                  <td className="right">{t.elo}</td>
                  <td>
                    {t.keepers.length ? t.keepers.map((k) => (
                      <div key={k.playerId} className="futures-keeper">
                        <PlayerLink id={k.playerId} /> <span className="muted small">R{k.cost}{k.waiver ? ' (waiver)' : ''}{k.year > 1 ? ` · yr ${k.year}` : ''}{k.age ? ` · age ${k.age}` : ''}{k.adp ? ` · ADP ${k.adp.toFixed(0)}` : ''} · proj {Math.round(idx(k.value))} · <span className="pos">+{Math.round(idx(k.surplus))}</span></span>
                      </div>
                    )) : <span className="muted">—</span>}
                  </td>
                  <td><Picks t={t} y={y1} idx={idx} /></td>
                  <td className="right">{Math.round(idx(t.equity[y1]))}</td>
                  <td className="right nowrap"><Parts t={t} y={y1} /></td>
                  <td className="right nowrap"><Parts t={t} y={y2} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="How it works">
        <ul className="futures-how">
          <li><b>One currency:</b> season value over replacement: a player's points per game above a replacement starter at his position (QB12, RB26, WR31, TE12), times 14 weeks.</li>
          <li><b>Picks:</b> the draft is a snake in reverse order of finish: the toilet-bowl loser picks 1.01, the champion 1.10, and it flips every round. Each overall pick is worth what that spot has returned in league history, from a curve fitted to every non-keeper pick: on a scale where 1.01 = 100: {Math.round(idx(pv(10)))} at 1.10, {Math.round(idx(pv(30)))} in round 3, {Math.round(idx(pv(60)))} in round 6 and {Math.round(idx(pv(100)))} after round 10. Keeper projections and pick equity in the table use the same scale. A live season sets next year's order from its finish odds. Two years out, the order is half projected strength, half an average slot.</li>
          <li><b>Keepers:</b> every rostered player is projected for next year from this year's per-game value, pulled toward his position's average (RBs and WRs keep about 55% of their edge, TEs 50%, QBs 30%) and adjusted for age (young RBs and WRs rise; RBs fall from 28, WRs from 28, TEs after 30, QBs after 34). The <Link to="/rules">keeper rules</Link> set his cost: a first keep can't be a player drafted in rounds 1–3, the cost halves each year he's kept again and stops at the 2nd round (a 4th becomes a 2nd and stays there), three keeps at most, a player picked up after being drafted elsewhere or dropped costs a 10th, and you need a pick in his round: without one he costs the next earlier round you hold (no 10th means a 9th). He's charged the value of that pick, and each team keeps the pair with the biggest gap between projected value and the pick they cost. Two years out, only keepers who can be kept again count, projected another year older.</li>
          <li><b>Market:</b> each keeper's projection is half the model above and half what Sleeper's PPR average draft position says he's worth (the historical value of that pick). On past seasons the blend beat either one alone. Next season's ADP starts thin and fills in through the offseason, so the lines get sharper as the draft nears.</li>
          <li><b>Refreshes:</b> the odds, the projected keepers and the breakdown below are published together on the 1st and 15th of each month (and right after each draft, when the board moves to the next two seasons), so they hold steady between updates. The arrows show which way each line moved since the last update.</li>
          <li><b>Skill:</b> franchise <Link to="/elo">Elo</Link> at the end of the season.</li>
          <li><b>Weights from a backtest:</b> 2024, 2025 and 2026 were each projected from the season before and compared with how teams actually scored. Keepers were the strongest signal (correlation 0.50 with next year's points per game), picks next (0.23), and Elo added nothing on its own (0.00). Keepers count 2×, picks 1×, Elo a small 0.5 ppg per standard deviation. Together (with the market blend) they correlate 0.54 with next year&apos;s scoring, up from 0.36 for the first version of this page. The spread they can't explain (about 9 ppg of true talent) sets how much each simulated team swings. That's 30 team-seasons, so expect the weights to move as more seasons come in.</li>
          <li><b>Simulation:</b> each season 20,000 times: 14 weeks with the median game, then a six-team bracket with two byes. No vig, so the implied odds add up to 100%.</li>
          <li><b>Title races:</b> titles so far, this season played out from its live title odds, then a champion drawn from each future season's odds; after the two projected years teams drift toward even.</li>
        </ul>
      </Card>
    </div>
  )
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function Move({ now, before }: { now: number; before: number | undefined }) {
  if (before == null || Math.abs(now - before) < 0.005) return <span className="futures-move" />
  const up = now > before
  return <span className={`futures-move ${up ? 'pos' : 'neg'}`} title={`${american(before)} → ${american(now)}`}>{up ? '▲' : '▼'}</span>
}

function Board({ year, teams, prev }: { year: number; teams: FutureTeam[]; prev: FutureTeam[] | null }) {
  const rows = [...teams].sort((a, b) => b.title[year] - a.title[year])
  const max = rows[0]?.title[year] || 1
  return (
    <Card title={`${year} Champion`} sub="Title odds" className="futures-board">
      <ol className="futures-list">
        {rows.map((t, i) => (
          <li key={t.memberId} style={{ '--tc': teamColor(t.memberId) } as CSSProperties}>
            <span className="futures-rank">{i + 1}</span>
            <Link to={`/member/${t.memberId}`} className="futures-team"><Avatar id={t.memberId} size={26} /><MemberLink id={t.memberId} avatar={false} /></Link>
            <span className="futures-bar"><i style={{ width: `${(t.title[year] / max) * 100}%` }} /></span>
            <b className={`futures-odds${i === 0 ? ' fav' : ''}`}><Move now={t.title[year]} before={prev?.find((x) => x.memberId === t.memberId)?.title[year]} />{american(t.title[year])}</b>
            <span className="futures-pct muted">{(t.title[year] * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function RaceBoard({ race }: { race: TitleRace }) {
  const max = race.teams[0]?.p || 1
  return (
    <Card title={`First to ${race.target} Titles`} sub={`Rings so far count, this season included.${race.medianYear ? ` Most likely settled by ${race.medianYear}.` : ''}`} className="futures-board">
      <ol className="futures-list">
        {race.teams.map((t, i) => (
          <li key={t.memberId} style={{ '--tc': teamColor(t.memberId) } as CSSProperties}>
            <span className="futures-rank">{i + 1}</span>
            <Link to={`/member/${t.memberId}`} className="futures-team">
              <Avatar id={t.memberId} size={26} /><MemberLink id={t.memberId} avatar={false} />
              {t.titles > 0 && <span className="futures-rings" title={`${t.titles} title${t.titles > 1 ? 's' : ''} so far`}>{'🏆'.repeat(t.titles)}</span>}
            </Link>
            <span className="futures-bar"><i style={{ width: `${(t.p / max) * 100}%` }} /></span>
            <b className={`futures-odds${i === 0 ? ' fav' : ''}`}>{american(t.p)}</b>
            <span className="futures-pct muted">{(t.p * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function Parts({ t, y }: { t: FutureTeam; y: number }) {
  const p = t.parts[y]
  const cls = (x: number) => (x > 0.25 ? 'pos' : x < -0.25 ? 'neg' : 'muted')
  return (
    <span className="futures-parts">
      <span className={cls(p.skill)}>{signed(p.skill)}</span>
      <span className={cls(p.keepers)}>{signed(p.keepers)}</span>
      <span className={cls(p.picks)}>{signed(p.picks)}</span>
      <b className={cls(p.total)}>{signed(p.total)}</b>
    </span>
  )
}

/** Every pick held, as round.spot (expected), traded-in picks marked with whose they were. */
function Picks({ t, y, idx }: { t: FutureTeam; y: number; idx: (v: number) => number }) {
  const lg = useLeague()
  const list = t.pickList?.[y]
  if (!list) return <span className="muted">—</span>
  const missing = Array.from({ length: 16 }, (_, i) => i + 1).filter((r) => !list.some((p) => p.round === r && p.from === t.memberId))
  return (
    <span className="futures-picks">
      {list.map((p, k) => {
        const traded = p.from !== t.memberId
        const name = lg.memberById[p.from]?.name ?? ''
        return (
          <i key={k} className={traded ? 'extra' : 'own'} title={`${p.round}.${String(Math.round(p.spot)).padStart(2, '0')}${traded ? ` (from ${name})` : ''} · value ${Math.round(idx(p.value))}`}>
            {p.round}.{String(Math.round(p.spot)).padStart(2, '0')}{traded && <small> {name.slice(0, 4)}</small>}
          </i>
        )
      })}
      {missing.map((r) => <i key={`x${r}`} className="none" title={`Own ${r}th-round pick traded away`}>{r}</i>)}
    </span>
  )
}
