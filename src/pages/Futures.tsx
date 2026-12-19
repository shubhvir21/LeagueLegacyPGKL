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

      <Card title="What's behind the odds" sub={`Projected strength in points per game against an average team. Keepers are the best legal pair for ${y1}; picks are the rounds each team owns.`}>
        <div className="table-wrap">
          <table className="futures-table">
            <thead>
              <tr>
                <th>Team</th>
                <th className="right">Elo</th>
                <th>{y1} keepers</th>
                <th>{y1} picks</th>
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
                        <PlayerLink id={k.playerId} /> <span className="muted small">R{k.cost}{k.year > 1 ? ` · yr ${k.year}` : ''}</span>
                      </div>
                    )) : <span className="muted">—</span>}
                  </td>
                  <td><Picks rounds={t.picks[y1]} /></td>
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
          <li><b>Skill:</b> franchise <Link to="/elo">Elo</Link>. Manager skill counts, but rosters turn over, so it's the smallest part: about 30% weight next season and 20% the season after.</li>
          <li><b>Keepers:</b> the best legal pair under the <Link to="/rules">keeper rules</Link> (not drafted in rounds 1–3, three-year cap, cost halves each year kept, waiver adds cost a 10th, and you need a pick in his round). Each is valued by his points per game over a replacement player at his position, minus what that round usually returns. Two years out, only keepers who can be kept again count.</li>
          <li><b>Picks:</b> keepers and picks are the same currency (a keeper is a pick that returns more than its round), so both count in full. Pick equity is what the rounds a team owns usually return, against the league average. Two years out, next year's picks count a little too, since that draft supplies the keepers.</li>
          <li><b>Title races:</b> start from each franchise's titles so far, play out this season from its live title odds if it's still going, then draw champions from each future season's odds. After the two projected years, teams drift toward even.</li>
          <li>Each season is simulated 20,000 times with random swings in how good every team turns out (bigger two years out): 14 weeks with the median game, then a six-team bracket with two byes.</li>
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
