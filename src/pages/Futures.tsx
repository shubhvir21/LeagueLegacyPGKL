import { useMemo, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useLeague } from '../lib/data'
import { american, futures, type FutureTeam, type TitleRace } from '../lib/futures'
import { Avatar, Card, MemberLink } from '../components/ui'
import { PlayerLink } from '../components/PlayerLink'
import { teamColor } from '../lib/colors'

const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`

export default function Futures() {
  const lg = useLeague()
  const f = useMemo(() => futures(lg), [lg])
  if (!f) return <div className="page"><h1>Futures</h1><p className="muted">No season to project from yet.</p></div>
  const [y1, y2] = f.years
  const pv = (k: number) => f.curve.A * Math.exp(-k / f.curve.tau) + f.curve.C
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Futures</h1>
          <p className="muted">Title odds for the next two seasons (it rolls forward after each draft), from franchise Elo, keepers and draft-pick equity. No vig: the implied odds add up to 100%.</p>
        </div>
      </div>

      <div className="futures-boards">
        {f.years.map((y) => <Board key={y} year={y} teams={f.teams} />)}
      </div>

      <h2 className="futures-section">Title Races</h2>
      <div className="futures-boards">
        {f.races.map((r) => <RaceBoard key={r.target} race={r} />)}
      </div>

      <Card title="What's behind the odds" sub={`Projected strength in points per game against an average team. Keepers: the pair with the most projected ${y1} value over the pick they cost (proj = projected season value over replacement, + = value over that pick). Picks: rounds owned for ${y1}, with the expected first-round slot from this season's finish.`}>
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
                        <PlayerLink id={k.playerId} /> <span className="muted small">R{k.cost}{k.waiver ? ' (waiver)' : ''}{k.year > 1 ? ` · yr ${k.year}` : ''}{k.age ? ` · age ${k.age}` : ''} · proj {Math.round(k.value)} · <span className="pos">+{Math.round(k.surplus)}</span></span>
                      </div>
                    )) : <span className="muted">—</span>}
                  </td>
                  <td><Picks rounds={t.picks[y1]} /><div className="muted small">1st-round slot ≈ 1.{String(Math.round(t.slot[y1])).padStart(2, '0')}</div></td>
                  <td className="right">{Math.round(t.equity[y1])}</td>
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
          <li><b>Picks:</b> the draft is a snake in reverse order of finish: the toilet-bowl loser picks 1.01, the champion 1.10, and it flips every round. Each overall pick is worth what that spot has returned in league history, from a curve fitted to every non-keeper pick: about {Math.round(pv(1))} at 1.01, {Math.round(pv(10))} at 1.10, {Math.round(pv(30))} in round 3, {Math.round(pv(60))} in round 6 and {Math.round(pv(100))} after round 10. A live season sets next year's order from its finish odds. Two years out, the order is half projected strength, half an average slot.</li>
          <li><b>Keepers:</b> every rostered player is projected for next year from this year's per-game value, pulled toward his position's average (RBs and WRs keep about 55% of their edge, TEs 50%, QBs 30%) and adjusted for age (young RBs and WRs rise; RBs fall from 28, WRs from 28, TEs after 30, QBs after 34). The <Link to="/rules">keeper rules</Link> set his cost: no rounds 1–3, a three-year cap, the cost halves each year kept, a player picked up after being drafted elsewhere or dropped costs a 10th (or his draft round if later), and you need a pick in his round. He's charged the value of that pick, and the pair with the most value over cost is assumed kept. Two years out, only keepers who can be kept again count, projected another year older.</li>
          <li><b>Skill:</b> franchise <Link to="/elo">Elo</Link> at the end of the season.</li>
          <li><b>Weights from a backtest:</b> 2024, 2025 and 2026 were each projected from the season before and compared with how teams actually scored. Keepers were the strongest signal (correlation 0.48 with next year's points per game), picks next (0.23), and Elo added nothing on its own (0.00). Keepers count 2×, picks 1×, Elo a small 0.5 ppg per standard deviation. Together they correlate 0.52 with next year's scoring, up from 0.36 for the first version of this page. The spread they can't explain (about 9 ppg of true talent) sets how much each simulated team swings. That's 30 team-seasons, so expect the weights to move as more seasons come in.</li>
          <li><b>Simulation:</b> each season 20,000 times: 14 weeks with the median game, then a six-team bracket with two byes. No vig, so the implied odds add up to 100%.</li>
          <li><b>Title races:</b> titles so far, this season played out from its live title odds, then a champion drawn from each future season's odds; after the two projected years teams drift toward even.</li>
        </ul>
      </Card>
    </div>
  )
}

function Board({ year, teams }: { year: number; teams: FutureTeam[] }) {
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
            <b className={`futures-odds${i === 0 ? ' fav' : ''}`}>{american(t.title[year])}</b>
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

function Picks({ rounds }: { rounds: number[] }) {
  const count: Record<number, number> = {}
  for (const r of rounds) count[r] = (count[r] ?? 0) + 1
  return (
    <span className="futures-picks" title={`${rounds.length} picks`}>
      {Array.from({ length: 16 }, (_, i) => i + 1).map((r) => (
        <i key={r} className={count[r] ? (count[r] > 1 ? 'extra' : 'own') : 'none'}>{count[r] > 1 ? `${r}×${count[r]}` : r}</i>
      ))}
    </span>
  )
}
