import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLeague } from '../lib/data'
import { fmt, headToHead, record, type Game, type ScheduledGame } from '../lib/stats'
import { Avatar, Card, MemberLink, RankBadge, TeamName } from '../components/ui'
import { gameOdds, preGameOdds, UPSET_LINE } from '../lib/upsets'
import { GameCard } from './Season'
import { playersOf } from '../lib/players'
import { PlayerLink } from '../components/PlayerLink'
import { Icon } from '../components/Icon'
import { Newsletter } from '../components/Newsletter'
import { CountUp, Flash } from '../components/Motion'
import { useLiveGames } from '../components/LiveMatchups'
import { sum } from '../lib/live'
import { teamColor } from '../lib/colors'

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

  // The season story shows once the year is over; in season, the slate and results carry the page.
  const story = current.complete ? <SeasonStoryStrip key="story" year={current.year} /> : null

  // Same live win odds as the Matchups page (Sleeper lineups + live scores), when Sleeper is on this week.
  const liveGames = useLiveGames(upcoming.length > 0)
  const liveFor = (g: ScheduledGame): LiveOdds | undefined => {
    if (liveGames.week !== g.week) return undefined
    const m = liveGames.games.find((x) => (x.x.memberId === g.a && x.y.memberId === g.b) || (x.x.memberId === g.b && x.y.memberId === g.a))
    if (!m) return undefined
    const [A, B] = m.x.memberId === g.a ? [m.x, m.y] : [m.y, m.x]
    const pA = m.x.memberId === g.a ? m.p : 1 - m.p
    const started = [...A.lines, ...B.lines].some((l) => l.actual !== 0)
    return { pA, expA: sum(A.lines, 'projected'), expB: sum(B.lines, 'projected'), ptsA: sum(A.lines, 'actual'), ptsB: sum(B.lines, 'actual'), started }
  }
  const anyStarted = upcoming.some((g) => liveFor(g)?.started)

  const upcomingCard = upcoming.length > 0 && (
    <Card
      key="upcoming"
      className="home-upcoming"
      title={<span className="slate-title"><span className="slate-week">Week {nextWeek}</span> {phase === 'live' ? 'This week' : 'Matchups'}</span>}
      sub={anyStarted ? 'In progress · live win odds' : phase === 'live' ? 'This week · win odds' : 'Up next · win odds'}
      right={phase === 'live' ? <Link to="/matchups">Live scores →</Link> : <Link to={`/season/${current.year}`}>Schedule →</Link>}
    >
      <Carousel>{upcoming.map((g) => <Preview key={g.a} g={g} odds live={liveFor(g)} />)}</Carousel>
    </Card>
  )

  const resultsCard = lastGames.length > 0 && (
    <Card
      key="results"
      className="home-results"
      title={<span className="slate-title"><span className="slate-week">Week {lastWeek}</span> Results</span>}
      right={<Link to={`/season/${current.year}`}>Season page →</Link>}
    >
      <Carousel>{lastGames.map((g) => <ResultCard key={g.a} g={g} games={lastGames} />)}</Carousel>
    </Card>
  )

  // In season the games lead the page in a full-width row; the offseason keeps the story and countdown.
  const slate: ReactNode[] =
    phase === 'live' ? [upcomingCard, resultsCard]
    : phase === 'between' ? [resultsCard, upcomingCard]
    : []
  const main: ReactNode[] = phase === 'offseason' ? [story, <OffseasonCard key="offseason" year={current.year} />] : []
  // Playoff picture from the latest published odds: clinched, bye, eliminated.
  const latestOdds = Object.entries(lg.raw.frozen ?? {})
    .filter(([k]) => k.startsWith(`${current.year}|`))
    .sort((a, b) => Number(b[0].split('|')[1]) - Number(a[0].split('|')[1]))[0]?.[1]
  const statusOf = (id: string) => {
    if (current.complete) return null
    const o = latestOdds?.teams.find((t) => t.memberId === id)
    if (!o) return null
    return o.bye === 1 ? 'bye' : o.playoff === 1 ? 'in' : o.playoff === 0 ? 'out' : null
  }

  const SHOWN_CHAMPS = 3
  return (
    <div className="page home-gameday">
      <section className={`home-hero ${phase === 'offseason' ? '' : 'slim'}`}>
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
      </section>

      {slate.length > 0 && <div className="home-slate">{slate}</div>}

      <div className="home-layout">
        <div className="home-main">
          {main}
          <Collapsible label="The PGKL Weekly"><Newsletter /></Collapsible>
        </div>

        <aside className="home-aside">
          <Card title={`${current.year} Standings`} right={<Link to={`/season/${current.year}`}>Full season →</Link>}>
            <div className="table-wrap"><table className="fit-table home-standings"><tbody>{current.teamSeasons.map((t, i) => (
              <tr key={t.memberId} className={!current.complete && i === current.playoffTeams - 1 ? 'cutline' : undefined}>
                <td><RankBadge rank={t.finalRank ?? t.regRank} n={current.teams} final={current.complete} /></td>
                <td className="grow">
                  <Link to={`/season/${current.year}/team/${t.memberId}`} className="member-link">
                    <Avatar id={t.memberId} />
                    <span className="hide-mobile"><TeamName id={t.memberId} season={current.year} /></span>
                    <span className="show-mobile">{lg.memberById[t.memberId]?.name}</span>
                  </Link>
                </td>
                <td className="status-cell">{(() => { const st = statusOf(t.memberId); return st && <span className={`po-tag ${st}`} title={st === 'bye' ? 'Clinched a first-round bye' : st === 'in' ? 'Clinched a playoff spot' : 'Eliminated from playoff contention'}>{st === 'bye' ? 'BYE' : st === 'in' ? 'IN' : 'OUT'}</span> })()}</td>
                <td>{record(t.wins, t.losses, t.ties)}</td>
                <td className="right hide-mobile pf-cell">{fmt(t.pf, 0)}</td>
              </tr>
            ))}</tbody></table></div>
            {!current.complete && <div className="muted small standings-key">Dashed line: playoff cut ({current.playoffTeams} teams){latestOdds ? ' · IN / BYE / OUT from the latest playoff odds' : ''}</div>}
          </Card>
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

interface LiveOdds { pA: number; expA: number; expB: number; ptsA: number; ptsB: number; started: boolean }

export function Preview({ g, odds = false, live }: { g: ScheduledGame; odds?: boolean; live?: LiveOdds }) {
  const lg = useLeague()
  const h = headToHead(lg, g.a, g.b)
  const team = (id: string) => lg.seasons[0].teamSeasons.find((t) => t.memberId === id)
  const pre = useMemo(() => (odds && !live ? preGameOdds(lg, g.season, g.week, g.a, g.b) : null), [odds, lg, g, live])
  const p = odds ? live ?? pre : null
  const form = (id: string) => lg.games
    .filter((x) => x.season === g.season && (x.a === id || x.b === id) && x.aPts + x.bPts > 0)
    .sort((a, b) => b.week - a.week).slice(0, 3).reverse()
    .map((x) => { const m = x.a === id ? x.aPts : x.bPts, o = x.a === id ? x.bPts : x.aPts; return m > o ? 'W' : m < o ? 'L' : 'T' })
  const playoffMeets = lg.games.filter((x) => x.playoff && x.bracket === 'winners' && ((x.a === g.a && x.b === g.b) || (x.a === g.b && x.b === g.a)))
  const side = (id: string, pct?: number) => {
    const t = team(id)
    return (
      <Link to={`/member/${id}`} className={`game-side win preview-side ${pct != null && pct > 0.5 ? 'fav' : ''}`} style={{ '--tc': teamColor(id) } as CSSProperties}>
        <Avatar id={id} size={28} />
        <span className="preview-id">
          <TeamName id={id} season={g.season} />
          <span className="preview-sub">
            <span className="preview-form" aria-label="Last 3 results">{form(id).map((r, i) => <i key={i} className={r}>{r}</i>)}</span>
            <span className="rec">{t ? record(t.wins, t.losses, t.ties) : ''}</span>
          </span>
        </span>
        {pct != null && <b className="preview-pct"><CountUp to={Math.round(pct * 100)} /><small>%</small></b>}
      </Link>
    )
  }
  return (
    <div className="preview">
      <div className="game">{side(g.a, p?.pA)}{side(g.b, p ? 1 - p.pA : undefined)}</div>
      {p && (<>
        <div className="preview-bar" title={`Projected ${fmt(p.expA, 1)} – ${fmt(p.expB, 1)}`} aria-label={`Win odds ${Math.round(p.pA * 100)}% – ${Math.round((1 - p.pA) * 100)}%`}>
          <span className={`a ${p.pA >= 0.5 ? 'fav' : ''}`} style={{ width: `${p.pA * 100}%`, background: teamColor(g.a) }} />
          <span className={`b ${p.pA < 0.5 ? 'fav' : ''}`} style={{ background: teamColor(g.b) }} />
        </div>
        <div className="preview-proj muted small">
          {live?.started
            ? <><span><b><Flash value={live.ptsA}>{fmt(live.ptsA, 1)}</Flash></b> · proj {fmt(p.expA, 1)}</span><span>proj {fmt(p.expB, 1)} · <b><Flash value={live.ptsB}>{fmt(live.ptsB, 1)}</Flash></b></span></>
            : <><span>Proj {fmt(p.expA, 1)}</span><span>Proj {fmt(p.expB, 1)}</span></>}
        </div>
      </>)}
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

/** Horizontal swipe row on phones (grid on wider screens) with position dots. */
function Carousel({ children }: { children: ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const n = children.length
  const onScroll = () => {
    const el = ref.current
    if (!el || !el.firstElementChild) return
    const w = (el.firstElementChild as HTMLElement).offsetWidth + 10
    setAt(Math.min(n - 1, Math.round(el.scrollLeft / w)))
  }
  return (
    <>
      <div ref={ref} className="game-grid home-carousel" onScroll={onScroll}>{children}</div>
      {n > 1 && <div className="carousel-dots" aria-hidden="true">{children.map((_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</div>}
    </>
  )
}

/** A final score with tags for the week's high score and upsets. */
function ResultCard({ g, games }: { g: Game; games: Game[] }) {
  const lg = useLeague()
  const top = Math.max(...games.flatMap((x) => [x.aPts, x.bPts]))
  const o = gameOdds(lg).find((x) => x.g.season === g.season && x.g.week === g.week && x.g.a === g.a && x.g.b === g.b)
  const upset = o?.winner && o.pWinner < UPSET_LINE
  const high = g.aPts === top || g.bPts === top
  return (
    <div className="home-result">
      <GameCard g={g} />
      {(upset || high) && (
        <div className="home-result-tags">
          {high && <span className="result-tag high"><Icon name="trophy" size={11} /> High score of the week</span>}
          {upset && <span className="result-tag upset">Upset · {Math.round(o!.pWinner * 100)}% pre-game</span>}
        </div>
      )}
    </div>
  )
}

