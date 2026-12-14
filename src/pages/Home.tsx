import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLeague } from '../lib/data'
import { fmt, headToHead, record, type Game, type ScheduledGame } from '../lib/stats'
import { Avatar, Card, MemberLink, RankBadge, TeamName } from '../components/ui'
import { powerRankings } from '../lib/weekly'
import { gameOdds, preGameOdds } from '../lib/upsets'
import { GameCard } from './Season'
import { playersOf } from '../lib/players'
import { PlayerLink } from '../components/PlayerLink'
import { Icon } from '../components/Icon'
import { Newsletter } from '../components/Newsletter'

function useIsMobile() {
  const q = '(max-width: 640px)'
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

/** Open on desktop, collapsed behind "Show" on phones. */
function Collapsible({ label, children }: { label: string; children: ReactNode }) {
  const mobile = useIsMobile()
  const [open, setOpen] = useState<boolean | null>(null)
  const shown = open ?? !mobile
  if (!mobile) return <>{children}</>
  return (
    <div className={`home-collapse ${shown ? 'open' : ''}`}>
      <button type="button" className="home-collapse-btn" onClick={() => setOpen(!shown)} aria-expanded={shown}>
        <span>{label}</span><span className="muted small">{shown ? 'Hide' : 'Show'}</span>
      </button>
      {shown && children}
    </div>
  )
}

type Phase = 'live' | 'between' | 'offseason'

export default function Home() {
  const lg = useLeague()
  const current = lg.seasons[0]
  const lastWeek = Math.max(0, ...lg.games.filter((g) => g.season === current.year).map((g) => g.week))
  const lastGames = lg.games.filter((g) => g.season === current.year && g.week === lastWeek)
  const scheduleWeeks = lg.schedule.filter((g) => g.season === current.year).map((g) => g.week)
  const nextWeek = scheduleWeeks.length ? Math.min(...scheduleWeeks) : null
  const upcoming = nextWeek == null ? [] : lg.schedule.filter((g) => g.season === current.year && g.week === nextWeek)
  const phase: Phase = current.complete || (!upcoming.length && !lastGames.length) ? 'offseason' : nextWeek === lg.nflWeek ? 'live' : 'between'
  const champs = lg.seasons.filter((s) => s.complete && s.champion) // newest first
  const reigning = champs[0]
  const pastChamps = champs.slice(1)
  const pm = playersOf(lg)
  const activity = [
    ...pm.moves.map((m) => ({ created: m.created, kind: m.type === 'free_agent' ? 'Free agent' : 'Waiver', m })),
    ...pm.drops.filter((d) => d.standalone).map((d) => ({ created: d.created, kind: 'Drop', d })),
    ...pm.trades.filter((t) => t.sides.some((x) => x.gets.length || x.picksIn.length)).map((t) => ({ created: t.created, kind: 'Trade', t })),
  ].sort((a, b) => b.created - a.created).slice(0, 10)
  const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

  const story = current.complete
    ? <SeasonStoryStrip key="story" year={current.year} />
    : lastGames.length > 0
      ? <WeeklyStoryStrip key="story" year={current.year} week={lastWeek} games={lastGames} />
      : null

  const upcomingCard = upcoming.length > 0 && (
    <Card
      key="upcoming"
      className="home-upcoming"
      title={<span className="slate-title"><span className="slate-week">Week {nextWeek}</span> {phase === 'live' ? 'This week' : 'Matchups'}</span>}
      sub={phase === 'live' ? 'In progress · pre-game win odds' : 'Up next · pre-game win odds'}
      right={phase === 'live' ? <Link to="/matchups">Live scores →</Link> : <Link to={`/season/${current.year}`}>Schedule →</Link>}
    >
      <div className="game-grid home-carousel">{upcoming.map((g) => <Preview key={g.a} g={g} odds />)}</div>
    </Card>
  )

  const resultsCard = lastGames.length > 0 && (
    <Card
      key="results"
      className="home-results"
      title={<span className="slate-title"><span className="slate-week">Week {lastWeek}</span> Results</span>}
      right={<Link to={`/season/${current.year}`}>Season page →</Link>}
    >
      <div className="game-grid home-carousel">{lastGames.map((g) => <GameCard key={g.a} g={g} />)}</div>
    </Card>
  )

  const main: ReactNode[] =
    phase === 'live' ? [upcomingCard, story, resultsCard]
    : phase === 'between' ? [story, resultsCard, upcomingCard]
    : [story, <OffseasonCard key="offseason" year={current.year} />]

  const SHOWN_CHAMPS = 3
  return (
    <div className="page home-gameday">
      <section className="home-hero">
        <div className="home-hero-main">
          <div className="eyebrow">Est. {lg.seasons.at(-1)?.year} · {current.year} season</div>
          <h1>{current.name}</h1>
          <p className="muted home-hero-sub">
            {lg.seasons.length} seasons · {current.teams} teams ·{' '}
            {current.complete ? 'Final' : `through week ${current.weeksPlayed}`}
          </p>
        </div>
        {reigning && (
          <Link to={`/season/${reigning.year}`} className="home-champ" title="Reigning champion">
            <div className="home-champ-badge"><Icon name="trophy" size={16} /></div>
            <Avatar id={reigning.champion!} size={56} />
            <div className="home-champ-meta">
              <span className="home-champ-label">Reigning champion</span>
              <b>{lg.memberById[reigning.champion!]?.name}</b>
              <span className="muted small">{reigning.year} title</span>
            </div>
          </Link>
        )}
      </section>

      {pastChamps.length > 0 && (
        <ol className="home-champ-history" aria-label="Past champions">
          {pastChamps.slice(0, SHOWN_CHAMPS).map((s) => (
            <li key={s.year}>
              <Link to={`/season/${s.year}`} className="home-champ-history-chip">
                <span className="champ-year">{s.year}</span>
                <Avatar id={s.champion!} size={18} />
                <span className="champ-name">{lg.memberById[s.champion!]?.name}</span>
              </Link>
            </li>
          ))}
          {pastChamps.length > SHOWN_CHAMPS && (
            <li><Link to="/history" className="home-champ-history-chip more">+{pastChamps.length - SHOWN_CHAMPS} more</Link></li>
          )}
        </ol>
      )}

      <RecordFact />

      <div className="home-layout">
        <div className="home-main">
          {main}
          <Collapsible label="The PGKL Weekly"><Newsletter /></Collapsible>
        </div>

        <aside className="home-aside">
          <Card title={`${current.year} Standings`} right={<Link to={`/season/${current.year}`}>Full season →</Link>}>
            <div className="table-wrap"><table className="fit-table home-standings"><tbody>{current.teamSeasons.map((t) => (
              <tr key={t.memberId}>
                <td><RankBadge rank={t.finalRank ?? t.regRank} n={current.teams} final={current.complete} /></td>
                <td className="grow">
                  <Link to={`/season/${current.year}/team/${t.memberId}`} className="member-link">
                    <Avatar id={t.memberId} />
                    <span className="hide-mobile"><TeamName id={t.memberId} season={current.year} /></span>
                    <span className="show-mobile">{lg.memberById[t.memberId]?.name}</span>
                  </Link>
                </td>
                <td>{record(t.wins, t.losses, t.ties)}</td>
                <td className="right hide-mobile">{fmt(t.pf)}</td>
              </tr>
            ))}</tbody></table></div>
          </Card>
          <Collapsible label="League Activity">
          <Card title="League Activity" sub="Latest transactions." right={<Link to="/frontoffice">All →</Link>}>
            <ul className="feed">
              {activity.map((a, i) => (
                <li key={i} className="feed-item">
                  <span className={`feed-icon ${a.kind === 'Trade' ? 'trade' : a.kind === 'Drop' ? 'drop' : 'add'}`}>
                    <Icon name={a.kind === 'Trade' ? 'swap' : a.kind === 'Drop' ? 'minus' : 'plus'} size={14} />
                  </span>
                  <div className="feed-body">
                    {'m' in a && a.m && (
                      <>
                        <div className="feed-line"><MemberLink id={a.m.memberId} avatar={false} /> <span className="muted">added</span> <PlayerLink id={a.m.playerId} /></div>
                        {a.m.dropId && <div className="feed-line small"><span className="muted">dropped</span> <PlayerLink id={a.m.dropId} /></div>}
                      </>
                    )}
                    {'d' in a && a.d && (
                      <div className="feed-line"><MemberLink id={a.d.memberId} avatar={false} /> <span className="muted">dropped</span> <PlayerLink id={a.d.playerId} /></div>
                    )}
                    {'t' in a && a.t && a.t.sides.map((x) => (
                      <div key={x.memberId} className="feed-line">
                        <MemberLink id={x.memberId} avatar={false} /> <span className="muted">gets</span>{' '}
                        {[...x.gets.map((p) => <PlayerLink key={p} id={p} />), ...x.picksIn.map((p) => <span key={p} className="pill" style={{ marginLeft: 0 }}>{p} pick</span>)]
                          .flatMap((el, j) => (j ? [<span key={`c${j}`} className="muted">, </span>, el] : [el]))}
                        {!x.gets.length && !x.picksIn.length && <span className="muted">nothing</span>}
                      </div>
                    ))}
                  </div>
                  <div className="feed-meta">
                    <span className="feed-kind">{a.kind}{'m' in a && a.m?.bid ? ` · $${a.m.bid}` : ''}</span>
                    <span className="muted small">{when(a.created)}</span>
                  </div>
                </li>
              ))}
              {!activity.length && <li className="muted">No transactions yet.</li>}
            </ul>
          </Card>
          </Collapsible>
        </aside>
      </div>
    </div>
  )
}

/** Offseason: countdown to next kickoff plus pointers to the draft and keepers. */
function OffseasonCard({ year }: { year: number }) {
  const lg = useLeague()
  const pm = playersOf(lg)
  // NFL kickoff: the Thursday after Labor Day (first Monday of September). Estimated; Sleeper gives no draft date.
  const kickoff = (() => {
    const now = new Date()
    for (let y = now.getFullYear(); ; y++) {
      const d = new Date(y, 8, 1)
      while (d.getDay() !== 1) d.setDate(d.getDate() + 1)
      d.setDate(d.getDate() + 3)
      if (d > now) return d
    }
  })()
  const days = Math.ceil((kickoff.getTime() - Date.now()) / 86400000)
  const done = pm.picks.filter((p) => !p.pending)
  const keepers = done.filter((p) => p.keeper && p.season === year)
  const bestKeeper = [...keepers].sort((a, b) => b.surplus - a.surplus)[0]
  const bestPick = [...done.filter((p) => !p.keeper && p.season === year)].sort((a, b) => b.surplus - a.surplus)[0]
  return (
    <Card title={`Road to ${year + 1}`} sub="Offseason" right={<Link to="/keepers">Keepers →</Link>}>
      <div className="home-countdown">
        <div className="home-countdown-num">{days}</div>
        <div>
          <b>days to NFL kickoff</b>
          <div className="muted small">Est. {kickoff.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · draft and keeper deadline land before it</div>
        </div>
      </div>
      <ul className="home-offseason-list">
        {bestPick && <li><Link to="/draft" className="home-tap">Best {year} draft pick: <PlayerLink id={bestPick.playerId} /> <span className="muted">({lg.memberById[bestPick.memberId]?.name}, round {bestPick.round})</span></Link></li>}
        {bestKeeper && <li><Link to="/keepers" className="home-tap">Best {year} keeper: <PlayerLink id={bestKeeper.playerId} /> <span className="muted">({lg.memberById[bestKeeper.memberId]?.name})</span></Link></li>}
        <li><Link to="/draft" className="home-tap">Draft boards and grades →</Link></li>
      </ul>
    </Card>
  )
}

/** One league record per day, rotating. */
function RecordFact() {
  const lg = useLeague()
  const facts = useMemo(() => {
    const nm = (id: string) => lg.memberById[id]?.name ?? id
    const played = lg.games.filter((g) => g.aPts > 0 && g.bPts > 0)
    const sides = played.flatMap((g) => [
      { id: g.a, opp: g.b, pts: g.aPts, oppPts: g.bPts, g },
      { id: g.b, opp: g.a, pts: g.bPts, oppPts: g.aPts, g },
    ])
    if (!sides.length) return []
    const out: { text: string; to: string }[] = []
    const hi = [...sides].sort((a, b) => b.pts - a.pts)[0]
    out.push({ text: `Highest score ever: ${nm(hi.id)} put up ${fmt(hi.pts, 1)} in week ${hi.g.week}, ${hi.g.season}.`, to: '/records' })
    const lo = [...sides].sort((a, b) => a.pts - b.pts)[0]
    out.push({ text: `Lowest score ever: ${nm(lo.id)} managed ${fmt(lo.pts, 1)} in week ${lo.g.week}, ${lo.g.season}.`, to: '/records' })
    const blow = [...sides].sort((a, b) => (b.pts - b.oppPts) - (a.pts - a.oppPts))[0]
    out.push({ text: `Biggest blowout: ${nm(blow.id)} beat ${nm(blow.opp)} by ${fmt(blow.pts - blow.oppPts, 1)} in ${blow.g.season}.`, to: '/records' })
    const wins = sides.filter((x) => x.pts > x.oppPts)
    const close = [...wins].sort((a, b) => (a.pts - a.oppPts) - (b.pts - b.oppPts))[0]
    if (close) out.push({ text: `Closest game ever: ${nm(close.id)} edged ${nm(close.opp)} by ${fmt(close.pts - close.oppPts, 2)} in ${close.g.season}.`, to: '/records' })
    const titles: Record<string, number> = {}
    for (const s of lg.seasons) if (s.champion) titles[s.champion] = (titles[s.champion] ?? 0) + 1
    const most = Object.entries(titles).sort((a, b) => b[1] - a[1])[0]
    if (most && most[1] > 1) out.push({ text: `Most titles: ${nm(most[0])} with ${most[1]} championships.`, to: '/history' })
    // This week in history: biggest score in the same week of a past season.
    const wk = lg.nflWeek
    const past = sides.filter((x) => x.g.week === wk && x.g.season !== lg.seasons[0].year).sort((a, b) => b.pts - a.pts)[0]
    if (past) out.unshift({ text: `This week in ${past.g.season}: ${nm(past.id)} scored ${fmt(past.pts, 1)} against ${nm(past.opp)}.`, to: `/season/${past.g.season}` })
    return out
  }, [lg])
  if (!facts.length) return null
  const day = Math.floor(Date.now() / 86400000)
  const f = facts[day % facts.length]
  return (
    <Link to={f.to} className="home-fact">
      <span className="home-fact-icon"><Icon name="book" size={14} /></span>
      <span>{f.text}</span>
    </Link>
  )
}

export function Preview({ g, odds = false }: { g: ScheduledGame; odds?: boolean }) {
  const lg = useLeague()
  const h = headToHead(lg, g.a, g.b)
  const team = (id: string) => lg.seasons[0].teamSeasons.find((t) => t.memberId === id)
  const p = useMemo(() => (odds ? preGameOdds(lg, g.season, g.week, g.a, g.b) : null), [odds, lg, g])
  const form = (id: string) => lg.games
    .filter((x) => x.season === g.season && (x.a === id || x.b === id) && x.aPts + x.bPts > 0)
    .sort((a, b) => b.week - a.week).slice(0, 3).reverse()
    .map((x) => { const m = x.a === id ? x.aPts : x.bPts, o = x.a === id ? x.bPts : x.aPts; return m > o ? 'W' : m < o ? 'L' : 'T' })
  const playoffMeets = lg.games.filter((x) => x.playoff && x.bracket === 'winners' && ((x.a === g.a && x.b === g.b) || (x.a === g.b && x.b === g.a)))
  const side = (id: string, pct?: number) => {
    const t = team(id)
    return (
      <Link to={`/member/${id}`} className="game-side win">
        <Avatar id={id} size={22} /> <TeamName id={id} season={g.season} />
        <span className="preview-form" aria-label="Last 3 results">{form(id).map((r, i) => <i key={i} className={r}>{r}</i>)}</span>
        <span className="muted small rec">{t ? record(t.wins, t.losses, t.ties) : ''}{pct != null && <b className="preview-pct"> {Math.round(pct * 100)}%</b>}</span>
      </Link>
    )
  }
  return (
    <div className="preview">
      <div className="game">{side(g.a, p?.pA)}{side(g.b, p ? 1 - p.pA : undefined)}</div>
      {p && (
        <div className="preview-bar" title={`Projected ${fmt(p.expA, 1)} – ${fmt(p.expB, 1)}`}>
          <span style={{ width: `${p.pA * 100}%` }} />
        </div>
      )}
      {playoffMeets.length > 0 && (
        <div className="preview-note"><Icon name="trophy" size={12} /> {playoffMeets.length === 1 ? `Met in the ${playoffMeets[0].season} playoffs` : `${playoffMeets.length} playoff meetings (last ${Math.max(...playoffMeets.map((x) => x.season))})`}</div>
      )}
      <div className="muted small preview-meta">
        <span>All-time: {lg.memberById[g.a]?.name} {record(h.w, h.l, h.t)}{h.streak && ` · streak ${h.streak[0] === 'W' ? lg.memberById[g.a]?.name : lg.memberById[g.b]?.name} ${h.streak.replace('L', 'W')}`}</span>
        <Link to={`/versus/${g.a}/${g.b}`} className="preview-h2h">H2H →</Link>
      </div>
    </div>
  )
}

/** Upcoming weeks for the current season, shown on its season page. */
export function UpcomingSchedule({ year }: { year: number }) {
  const lg = useLeague()
  // Playoff weeks hold Sleeper's placeholder pairings until the bracket is set.
  const weeks = [...new Set(lg.schedule.filter((g) => g.season === year && !g.playoff).map((g) => g.week))].sort((a, b) => a - b)
  return (
    <>
      {weeks.length > 0 && <h2>Upcoming Schedule</h2>}
      {weeks.map((w, i) => (
        <Card key={w} title={`Week ${w}`} sub={i === 0 && w === lg.nflWeek ? 'This week · in progress' : i === 0 ? 'Up next' : 'Upcoming'}>
          <div className="game-grid">{lg.schedule.filter((g) => g.season === year && g.week === w).map((g) => <Preview key={g.a} g={g} />)}</div>
        </Card>
      ))}
    </>
  )
}

type StoryBeat = { icon: string; label: string; who: ReactNode; detail?: ReactNode; to?: string; tone?: 'pos' | 'neg' }

function StoryStrip({ title, right, beats }: { title: string; right?: ReactNode; beats: StoryBeat[] }) {
  if (!beats.length) return null
  return (
    <section className="story-strip" aria-label={title}>
      <div className="story-strip-head">
        <h2>{title}</h2>
        {right}
      </div>
      <ul className="story-beats">
        {beats.map((b, i) => {
          const inner = (
            <>
              <span className={`story-beat-icon ${b.tone ?? ''}`}><Icon name={b.icon} size={14} /></span>
              <span className="story-beat-body">
                <span className="story-beat-label">{b.label}</span>
                <span className="story-beat-who">{b.who}</span>
                {b.detail && <span className="story-beat-detail muted">{b.detail}</span>}
              </span>
            </>
          )
          return (
            <li key={i} className={`story-beat ${b.tone ?? ''}`}>
              {b.to ? <Link to={b.to} className="story-beat-link">{inner}</Link> : <div className="story-beat-link">{inner}</div>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** In-season: narrative beats from the latest completed week. */
function WeeklyStoryStrip({ year, week, games }: { year: number; week: number; games: Game[] }) {
  const lg = useLeague()
  const power = useMemo(() => powerRankings(lg, year), [lg, year])
  const latest = power.at(-1)
  const upset = useMemo(
    () => gameOdds(lg).filter((o) => o.g.season === year && o.g.week === week && o.winner).sort((a, b) => a.pWinner - b.pWinner)[0],
    [lg, year, week],
  )
  const sides = games.flatMap((g) => [
    { id: g.a, pts: g.aPts, opp: g.b, oppPts: g.bPts },
    { id: g.b, pts: g.bPts, opp: g.a, oppPts: g.aPts },
  ]).filter((x) => x.pts > 0)
  if (!sides.length) return null
  const nm = (id: string) => lg.memberById[id]?.name ?? id
  const top = [...sides].sort((a, b) => b.pts - a.pts)[0]
  const low = [...sides].sort((a, b) => a.pts - b.pts)[0]
  const wins = sides.filter((x) => x.pts > x.oppPts)
  const close = [...wins].sort((a, b) => (a.pts - a.oppPts) - (b.pts - b.oppPts))[0]
  const blow = [...wins].sort((a, b) => (b.pts - b.oppPts) - (a.pts - a.oppPts))[0]
  const hot = latest ? [...latest.rows].sort((a, b) => b.recent - a.recent)[0] : null
  const pct = (p: number) => `${Math.round(p * 100)}%`

  const beats: StoryBeat[] = [
    { icon: 'rocket', label: 'Top score', who: nm(top.id), detail: fmt(top.pts, 1), to: `/member/${top.id}` },
    { icon: 'minus', label: 'Low score', who: nm(low.id), detail: `${fmt(low.pts, 1)} · owes the recap`, to: `/member/${low.id}`, tone: 'neg' },
  ]
  if (close) beats.push({ icon: 'scale', label: 'Closest', who: nm(close.id), detail: `over ${nm(close.opp)} by ${fmt(close.pts - close.oppPts, 1)}`, to: `/member/${close.id}` })
  if (blow && blow !== close) beats.push({ icon: 'zap', label: 'Blowout', who: nm(blow.id), detail: `over ${nm(blow.opp)} by ${fmt(blow.pts - blow.oppPts, 1)}`, to: `/member/${blow.id}`, tone: 'pos' })
  if (upset && upset.pWinner < 0.5) {
    beats.push({ icon: 'zap', label: 'Upset', who: nm(upset.winner!), detail: `won at ${pct(upset.pWinner)} vs ${nm(upset.loser!)}`, to: `/member/${upset.winner!}`, tone: 'pos' })
  }
  if (hot) {
    beats.push({ icon: 'flame', label: 'Hottest', who: <TeamName id={hot.memberId} season={year} />, detail: `${fmt(hot.recent, 1)} /g last 3`, to: `/member/${hot.memberId}` })
  }

  return (
    <StoryStrip
      title={`Week ${week} story`}
      right={<Link to={`/season/${year}`}>Full recap →</Link>}
      beats={beats.slice(0, 6)}
    />
  )
}

/** Season complete: compact year-end highlight reel. */
function SeasonStoryStrip({ year }: { year: number }) {
  const lg = useLeague()
  const s = lg.seasons.find((x) => x.year === year)
  if (!s) return null
  const nm = (id?: string | null) => (id ? lg.memberById[id]?.name ?? id : '—')
  const regChamp = s.teamSeasons.find((t) => t.regRank === 1)
  const pointsKing = [...s.teamSeasons].sort((a, b) => b.pf - a.pf)[0]
  const games = lg.games.filter((g) => g.season === year)
  const sides = games.flatMap((g) => [
    { id: g.a, pts: g.aPts, opp: g.b, oppPts: g.bPts },
    { id: g.b, pts: g.bPts, opp: g.a, oppPts: g.aPts },
  ]).filter((x) => x.pts > 0)
  const high = sides.length ? [...sides].sort((a, b) => b.pts - a.pts)[0] : null

  const beats: StoryBeat[] = []
  if (s.champion) {
    beats.push({
      icon: 'trophy',
      label: 'Champion',
      who: nm(s.champion),
      detail: s.runnerUp ? `beat ${nm(s.runnerUp)} in the final` : undefined,
      to: `/member/${s.champion}`,
      tone: 'pos',
    })
  }
  if (regChamp) {
    beats.push({
      icon: 'crown',
      label: 'Regular-season champ',
      who: nm(regChamp.memberId),
      detail: `${record(regChamp.wins, regChamp.losses, regChamp.ties)} · 1 seed`,
      to: `/member/${regChamp.memberId}`,
    })
  }
  if (pointsKing) {
    beats.push({
      icon: 'flame',
      label: 'Points king',
      who: nm(pointsKing.memberId),
      detail: `${fmt(pointsKing.pf, 1)} PF`,
      to: `/member/${pointsKing.memberId}`,
    })
  }
  if (high) {
    beats.push({
      icon: 'rocket',
      label: 'Highest score',
      who: nm(high.id),
      detail: fmt(high.pts, 1),
      to: `/member/${high.id}`,
    })
  }
  if (s.toiletBowlLoser) {
    beats.push({
      icon: 'bomb',
      label: 'Toilet bowl',
      who: nm(s.toiletBowlLoser),
      detail: 'last place · recap duty',
      to: `/member/${s.toiletBowlLoser}`,
      tone: 'neg',
    })
  }
  if (s.third && s.third !== s.champion) {
    beats.push({
      icon: 'medal',
      label: 'Third place',
      who: nm(s.third),
      to: `/member/${s.third}`,
    })
  }

  return (
    <StoryStrip
      title={`${year} season recap`}
      right={<Link to={`/season/${year}`}>All awards →</Link>}
      beats={beats.slice(0, 6)}
    />
  )
}
