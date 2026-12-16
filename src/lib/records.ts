// Record Book: ranked lists computed from the league model.
import { careers, fmt, ordinal, pct, record, type Game, type League, type TeamSeason } from './stats'
import { gameOdds, type GameOdds } from './upsets'
import { franchiseElo } from './elo'
import { managementCached, managementCareer } from './management'
import { playerName, playerPos, playersOf, type Move, type Pick } from './players'
import { rivalries } from './rivalry'
import { franchiseOf, managerKey, managerLabel, tenures } from './tenure'

const UPSET_TIP = 'pre-game chance from projected lineups and form'

export interface RecordRow {
  memberId: string
  memberId2?: string // second holder, for records both teams share
  value: number
  display: string
  context: string // season / week / opponent
  link?: string
}
export interface RecordDef {
  id: string
  category: Category
  title: string
  desc: string
  positive: boolean // good thing to hold vs a blunder
  rows: RecordRow[] // best first
}
export const CATEGORIES = ['League', 'Season', 'Matchup', 'Playoffs', 'Front Office', 'Streaks & Droughts'] as const
export type Category = (typeof CATEGORIES)[number]

/** One row per team per week (both sides of every game). */
export interface TeamWeek {
  season: number
  week: number
  memberId: string
  oppId: string
  pts: number
  oppPts: number
  playoff: boolean
  bracket: Game['bracket']
  place?: number
  /** Real toilet bowl game: losers bracket minus the 7th/8th consolation game. */
  toilet: boolean
}
export function teamWeeks(lg: League): TeamWeek[] {
  return lg.games.flatMap((g) => [
    { season: g.season, week: g.week, memberId: g.a, oppId: g.b, pts: g.aPts, oppPts: g.bPts, playoff: g.playoff, bracket: g.bracket, place: g.place, toilet: g.bracket === 'losers' && g.lPlace !== 3 },
    { season: g.season, week: g.week, memberId: g.b, oppId: g.a, pts: g.bPts, oppPts: g.aPts, playoff: g.playoff, bracket: g.bracket, place: g.place, toilet: g.bracket === 'losers' && g.lPlace !== 3 },
  ])
}

const top = <T,>(items: T[], f: (x: T) => number, asc = false, n = 25) =>
  [...items].sort((a, b) => (asc ? f(a) - f(b) : f(b) - f(a))).slice(0, n)

export function buildRecords(lg: League): RecordDef[] {
  // Records belong to managers, not franchises: every holder is a manager key (the franchise id for
  // its current manager, franchise|manager for a past one), so a takeover doesn't inherit records.
  const kOf = (season: number, id: string) => managerKey(lg, season, id)
  const tk = (t: TeamSeason) => kOf(t.season, t.memberId)
  const name = (key: string) => managerLabel(lg, key)
  const cr = careers(lg, { byManager: true })
  const tsAll = lg.seasons.flatMap((s) => s.teamSeasons)
  const tsDone = lg.seasons.filter((s) => s.complete).flatMap((s) => s.teamSeasons)
  const tw = teamWeeks(lg).map((t) => ({ ...t, key: kOf(t.season, t.memberId), oppKey: kOf(t.season, t.oppId) }))
  type KTW = (typeof tw)[number]
  const regTw = tw.filter((t) => !t.playoff)
  const defs: RecordDef[] = []
  // Postseason records live in their own chapter, whichever helper builds them.
  const PLAYOFF_IDS = new Set(['titles', 'podiums', 'playoffs', 'semis', 'byes', 'pwins', 'popct', 'popct-low', 'toilet', 's-run', 's-miss'])
  // League (career) records and chud-cords need 2+ seasons, so a short stint can't own them.
  const seasonsOf = Object.fromEntries(cr.map((r) => [r.key, r.seasons.length]))
  const add = (category: Category, id: string, title: string, desc: string, positive: boolean, rows: RecordRow[]) => {
    const cat = PLAYOFF_IDS.has(id) ? 'Playoffs' : category
    defs.push({ id, category: cat, title, desc, positive, rows: cat === 'League' ? rows.filter((r) => (seasonsOf[r.memberId] ?? 0) >= 2) : rows })
  }

  // ---------- League (career) ----------
  const career = (id: string, title: string, desc: string, positive: boolean, f: (r: (typeof cr)[number]) => number, show: (r: (typeof cr)[number]) => string, asc = false) =>
    add('League', id, title, desc, positive, top(cr, f, asc).map((r) => ({ memberId: r.key, value: f(r), display: show(r), context: detail[id]?.(r) ?? `${r.seasons.length} seasons`, link: `/member/${r.key}` })))
  // Rates need a real sample: 8 regular-season games (counted live, in-progress season included), three playoff games for the playoffs.
  const crFull = cr.filter((r) => r.games >= 8)
  const crPo = cr.filter((r) => r.playoffW + r.playoffL >= 3)
  // Career win %, all-play % and PPG records (best and worst) need two seasons, so a short stint can't own them.
  const crTwo = crFull.filter((r) => r.seasons.length >= 2)
  const careerOf = (pool: typeof cr, id: string, title: string, desc: string, positive: boolean, f: (r: (typeof cr)[number]) => number, show: (r: (typeof cr)[number]) => string, asc = false) =>
    add('League', id, title, desc, positive, top(pool, f, asc).map((r) => ({ memberId: r.key, value: f(r), display: show(r), context: detail[id]?.(r) ?? `${r.seasons.length} seasons`, link: `/member/${r.key}` })))
  const winPct = (r: (typeof cr)[number]) => r.wins / (r.wins + r.losses + r.ties || 1)
  const apPct = (r: (typeof cr)[number]) => (r.apW + r.apT / 2) / (r.apW + r.apL + r.apT || 1)
  const ppg = (r: (typeof cr)[number]) => r.pf / (r.games || 1)
  const poPct = (r: (typeof cr)[number]) => r.playoffW / (r.playoffW + r.playoffL || 1)
  const done = lg.seasons.filter((s) => s.complete)
  const placeKey = (s: (typeof done)[number], id: string | null) => (id ? kOf(s.year, id) : null)
  const podiums = (id: string) => done.filter((s) => [s.champion, s.runnerUp, s.third].map((x) => placeKey(s, x)).includes(id)).length
  const coachOf = (id: string) => { const ts = tsAll.filter((t) => tk(t) === id && t.maxPf); const max = ts.reduce((a, t) => a + t.maxPf!, 0); return max ? (ts.reduce((a, t) => a + t.pf, 0) / max) * 100 : 0 }
  const mgrDone = managementCached(lg).filter((r) => !r.inProgress).map((r) => ({ ...r, memberId: kOf(r.season, r.memberId) }))
  const mgr = Object.fromEntries(managementCareer(mgrDone).map((r) => [r.memberId, r.managerScore]))
  const crMgr = cr.filter((r) => mgr[r.key] != null)
  // Weekly low score: the bottom regular-season score of the week.
  const weekLow: Record<string, number> = {}
  for (const t of regTw.filter((t) => t.pts > 0)) { const k = `${t.season}|${t.week}`; weekLow[k] = Math.min(weekLow[k] ?? Infinity, t.pts) }
  const lows = (id: string) => regTw.filter((t) => t.key === id && t.pts > 0 && t.pts === weekLow[`${t.season}|${t.week}`]).length
  // Toilet bowl: the lower score advances, so every toilet bowl game (first round or final) you scored less in counts.
  const toiletLosses = (id: string) => tw.filter((t) => t.key === id && t.toilet && t.pts > 0 && t.pts < t.oppPts).length

  // Supporting detail shown next to each career value.
  const mine = (id: string) => tsAll.filter((t) => tk(t) === id).sort((a, b) => a.season - b.season)
  const years = (xs: number[]) => [...xs].sort((a, b) => a - b).join(', ') || '—'
  const bestSeason = (id: string, f: (t: TeamSeason) => number, sign: 1 | -1) => { const t = [...mine(id)].sort((a, b) => sign * (f(b) - f(a)))[0]; return t ? `${signed(f(t))} in ${t.season}` : '' }
  const week = (id: string, sign: 1 | -1) => { const t = regTw.filter((x) => x.key === id && x.pts > 0).sort((a, b) => sign * (b.pts - a.pts))[0]; return t ? `${fmt(t.pts)} · ${t.season} W${t.week}` : '' }
  const leaguePpg = cr.reduce((a, r) => a + r.pf, 0) / (cr.reduce((a, r) => a + r.games, 0) || 1)
  const mgrRow = Object.fromEntries(managementCareer(mgrDone).map((r) => [r.memberId, r]))
  const pts = (n: number) => `${n >= 0 ? '+' : ''}${fmt(n, 0)}`
  const detail: Record<string, (r: (typeof cr)[number]) => string> = {
    winpct: (r) => record(r.wins, r.losses, r.ties),
    medpct: (r) => `${record(medOf(r.key).w, medOf(r.key).l, 0)} vs median`,
    'medpct-low': (r) => `${record(medOf(r.key).w, medOf(r.key).l, 0)} vs median`,
    over500: (r) => years(over(r.key).map((t) => t.season)),
    under500: (r) => years(under(r.key).map((t) => t.season)),
    'winpct-low': (r) => record(r.wins, r.losses, r.ties),
    appct: (r) => `${record(r.apW, r.apL, r.apT)} all-play`,
    'appct-low': (r) => `${record(r.apW, r.apL, r.apT)} all-play`,
    ppg: (r) => `${fmt(r.pf, 0)} pts`,
    'ppg-low': (r) => `${fmt(r.pf, 0)} pts`,
    titles: (r) => years(done.filter((s) => placeKey(s, s.champion) === r.key).map((s) => s.year)),
    podiums: (r) => [...done].sort((a, b) => a.year - b.year).filter((s) => [s.champion, s.runnerUp, s.third].map((x) => placeKey(s, x)).includes(r.key)).map((s) => `${ordinal(placeKey(s, s.champion) === r.key ? 1 : placeKey(s, s.runnerUp) === r.key ? 2 : 3)} ${s.year}`).join(' · ') || '—',
    playoffs: (r) => years(mine(r.key).filter((t) => t.madePlayoffs).map((t) => t.season)),
    popct: (r) => `${record(r.playoffW, r.playoffL)} · ${years(mine(r.key).filter((t) => t.madePlayoffs).map((t) => t.season))}`,
    'popct-low': (r) => `${record(r.playoffW, r.playoffL)} · ${years(mine(r.key).filter((t) => t.madePlayoffs).map((t) => t.season))}`,
    pwins: (r) => `${record(r.playoffW, r.playoffL)} in the playoffs`,
    avgfinish: (r) => mine(r.key).filter((t) => done.some((s) => s.year === t.season) && t.finalRank).map((t) => ordinal(t.finalRank!)).join(' · '),
    coach: (r) => `${fmt(mine(r.key).reduce((a, t) => a + (t.maxPf ? t.maxPf - t.pf : 0), 0), 0)} pts left on bench`,
    luck: (r) => `best: ${bestSeason(r.key, (t) => t.luck, 1)}`,
    unluck: (r) => `worst: ${bestSeason(r.key, (t) => t.luck, -1)}`,
    highs: (r) => `best: ${week(r.key, 1)}`,
    lows: (r) => `worst: ${week(r.key, -1)}`,
    papg: (r) => `${signed(r.pa / (r.games || 1) - leaguePpg)} vs league avg`,
    toilet: (r) => years([...new Set(tw.filter((t) => t.key === r.key && t.toilet && t.pts > 0 && t.pts < t.oppPts).map((t) => t.season))]),
    mgr: (r) => { const m = mgrRow[r.key]; return m ? `lineups ${fmt(m.coachScore, 0)} · waivers ${pts(m.waiverValue)} pts/yr · trades ${pts(m.tradeValue)} pts/yr` : '' },
    'mgr-low': (r) => { const m = mgrRow[r.key]; return m ? `lineups ${fmt(m.coachScore, 0)} · waivers ${pts(m.waiverValue)} pts/yr · trades ${pts(m.tradeValue)} pts/yr` : '' },
  }

  careerOf(crTwo, 'winpct', 'Best Win Percentage', 'All-time regular-season win % (incl. median). Needs 2+ seasons.', true, winPct, (r) => pct(r.wins, r.losses, r.ties))
  careerOf(crTwo, 'appct', 'Best All-Play Percentage', 'All-time all-play win %. Needs 2+ seasons.', true, apPct, (r) => pct(r.apW, r.apL, r.apT))
  careerOf(crTwo, 'ppg', 'Best Points Per Game', 'All-time regular-season points per game. Needs 2+ seasons.', true, ppg, (r) => fmt(ppg(r)))
  career('titles', 'Most Championships', 'League titles won.', true, (r) => r.titles, (r) => String(r.titles))
  career('podiums', 'Most Podium Finishes', 'Seasons finishing 1st, 2nd or 3rd.', true, (r) => podiums(r.key), (r) => String(podiums(r.key)))
  // Competitive playoff games: winners bracket, minus the 5th-place game.
  const runGames = (t: TeamSeason) => tw.filter((x) => x.season === t.season && x.memberId === t.memberId && x.bracket === 'winners' && x.place !== 5 && x.pts > 0)
  const semisSeasons = (id: string) => tsDone.filter((t) => tk(t) === id && runGames(t).length >= 2).map((t) => t.season)
  const semisOf = (id: string) => semisSeasons(id).length
  detail.semis = (r) => years(semisSeasons(r.key))
  career('playoffs', 'Most Playoff Appearances', 'Seasons reaching the winners bracket.', true, (r) => r.playoffs, (r) => String(r.playoffs))
  career('semis', 'Most Semifinal Appearances', 'Seasons reaching the semifinals (byes count).', true, (r) => semisOf(r.key), (r) => String(semisOf(r.key)))
  // Byes: a top-2 regular-season finish in a season with a 6-team bracket.
  const byeSeasons = (id: string) => tsDone.filter((t) => tk(t) === id && t.madePlayoffs && t.regRank <= 2 && lg.seasons.find((x) => x.year === t.season)?.playoffTeams === 6).map((t) => t.season)
  detail.byes = (r) => years(byeSeasons(r.key))
  career('byes', 'Most Playoff Byes', 'Seasons earning a first-round bye (top-2 regular-season finish).', true, (r) => byeSeasons(r.key).length, (r) => String(byeSeasons(r.key).length))
  career('pwins', 'Most Playoff Wins', 'Winners-bracket games won.', true, (r) => r.playoffW, (r) => String(r.playoffW))
  careerOf(cr.filter((r) => r.avgFinish != null), 'avgfinish', 'Best Average Finish', 'Average final place across completed seasons.', true, (r) => r.avgFinish!, (r) => r.avgFinish!.toFixed(1), true)
  career('coach', 'Best Career Coach Score', 'All-time points ÷ max possible points from your rosters.', true, (r) => coachOf(r.key), (r) => coachOf(r.key).toFixed(1))
  careerOf(crMgr, 'mgr', 'Best Manager Score', 'Career average Manager Score (lineups, waivers and trades, 0–100).', true, (r) => mgr[r.key], (r) => mgr[r.key].toFixed(0))
  career('luck', 'Luckiest All-Time', 'Total luck (actual minus expected H2H wins).', true, (r) => careerSum(tsAll.filter((t) => tk(t) === r.key), (t) => t.luck), (r) => signed(careerSum(tsAll.filter((t) => tk(t) === r.key), (t) => t.luck)))
  career('highs', 'Most Weekly High Scores', 'Weeks finishing as the top scorer.', true, (r) => careerSum(tsAll.filter((t) => tk(t) === r.key), (t) => t.highScores), (r) => String(careerSum(tsAll.filter((t) => tk(t) === r.key), (t) => t.highScores)))

  // Median record and winning / losing seasons, from each manager's own team-seasons.
  const medOf = (id: string) => { const ts = tsAll.filter((t) => tk(t) === id); return { w: careerSum(ts, (t) => t.medW), l: careerSum(ts, (t) => t.medL) } }
  const medPct = (r: (typeof cr)[number]) => { const m = medOf(r.key); return m.w / (m.w + m.l || 1) }
  const medShow = (r: (typeof cr)[number]) => { const m = medOf(r.key); return pct(m.w, m.l) }
  const crMed = crTwo.filter((r) => { const m = medOf(r.key); return m.w + m.l >= 8 })
  careerOf(crMed, 'medpct', 'Best Median Win Percentage', 'All-time record in the weekly median game. Needs 2+ seasons.', true, medPct, medShow)
  const doneSeasons = (id: string) => tsDone.filter((t) => tk(t) === id)
  const over = (id: string) => doneSeasons(id).filter((t) => t.wins > t.losses)
  const under = (id: string) => doneSeasons(id).filter((t) => t.wins < t.losses)
  career('over500', 'Most Seasons Over .500', 'Completed seasons with more wins than losses (incl. median).', true, (r) => over(r.key).length, (r) => String(over(r.key).length))
  careerOf(crTwo, 'winpct-low', 'Worst Win Percentage', 'All-time regular-season win % (incl. median). Needs 2+ seasons.', false, winPct, (r) => pct(r.wins, r.losses, r.ties), true)
  careerOf(crTwo, 'appct-low', 'Worst All-Play Percentage', 'All-time all-play win %. Needs 2+ seasons.', false, apPct, (r) => pct(r.apW, r.apL, r.apT), true)
  careerOf(crTwo, 'ppg-low', 'Worst Points Per Game', 'All-time regular-season points per game. Needs 2+ seasons.', false, ppg, (r) => fmt(ppg(r)), true)
  careerOf(crFull, 'papg', 'Most Points Against Per Game', 'All-time regular-season points allowed per game. The schedule hated you.', false, (r) => r.pa / (r.games || 1), (r) => fmt(r.pa / (r.games || 1)))
  careerOf(crMed, 'medpct-low', 'Worst Median Win Percentage', 'All-time record in the weekly median game. Needs 2+ seasons.', false, medPct, medShow, true)
  career('under500', 'Most Seasons Under .500', 'Completed seasons with more losses than wins (incl. median).', false, (r) => under(r.key).length, (r) => String(under(r.key).length))
  careerOf(crPo, 'popct-low', 'Worst Playoff Win Percentage', 'Winners-bracket record. Needs 3+ playoff games.', false, poPct, (r) => pct(r.playoffW, r.playoffL), true)
  career('toilet', 'Most Toilet Bowl Losses', 'Toilet bowl games where you scored less, semifinals and finals.', false, (r) => toiletLosses(r.key), (r) => String(toiletLosses(r.key)))
  career('lows', 'Most Weekly Low Scores', 'Weeks finishing as the bottom scorer.', false, (r) => lows(r.key), (r) => String(lows(r.key)))
  careerOf(crMgr, 'mgr-low', 'Worst Manager Score', 'Career average Manager Score (lineups, waivers and trades, 0–100).', false, (r) => mgr[r.key], (r) => mgr[r.key].toFixed(0), true)
  career('unluck', 'Unluckiest All-Time', 'Lowest total luck.', false, (r) => careerSum(tsAll.filter((t) => tk(t) === r.key), (t) => t.luck), (r) => signed(careerSum(tsAll.filter((t) => tk(t) === r.key), (t) => t.luck)), true)

  // ---------- Season ----------
  // Scoring, win % and lineup records include the season in progress (tagged "in progress");
  // anything about finishes, playoffs, season scores or full-season Elo uses completed seasons only.
  const inProgress = new Set(lg.seasons.filter((x) => !x.complete).map((x) => x.year))
  const ctx = (t: TeamSeason) => `${t.season} · ${t.teamName}${inProgress.has(t.season) ? ' (in progress)' : ''}`
  const season = (id: string, title: string, desc: string, positive: boolean, pool: TeamSeason[], f: (t: TeamSeason) => number, show: (t: TeamSeason) => string, asc = false) =>
    add('Season', id, title, desc, positive, top(pool, f, asc).map((t) => ({ memberId: tk(t), value: f(t), display: show(t), context: ctx(t), link: `/season/${t.season}/team/${t.memberId}` })))
  season('s-ppg', 'Best Points Per Game', 'Regular-season PPG.', true, tsAll, (t) => t.pf / (t.games || 1), (t) => fmt(t.pf / (t.games || 1)))
  season('s-winpct', 'Best Win Percentage', 'Regular-season win % incl. median.', true, tsAll, (t) => t.wins / (t.wins + t.losses + t.ties || 1), (t) => `${record(t.wins, t.losses, t.ties)} (${pct(t.wins, t.losses, t.ties)})`)
  season('s-winpct-low', 'Worst Win Percentage', 'Regular-season win % incl. median.', false, tsAll, (t) => t.wins / (t.wins + t.losses + t.ties || 1), (t) => `${record(t.wins, t.losses, t.ties)} (${pct(t.wins, t.losses, t.ties)})`, true)
  const apSeason = (t: TeamSeason) => (t.apW + t.apT / 2) / (t.apW + t.apL + t.apT || 1)
  season('s-ap', 'Best All-Play Percentage', 'All-play win % (your record if you played every team every week).', true, tsAll, apSeason, (t) => `${pct(t.apW, t.apL, t.apT)} (${record(t.apW, t.apL, t.apT)})`)
  season('s-ap-low', 'Worst All-Play Percentage', 'All-play win % (your record if you played every team every week).', false, tsAll, apSeason, (t) => `${pct(t.apW, t.apL, t.apT)} (${record(t.apW, t.apL, t.apT)})`, true)
  season('s-pa', 'Most Points Against Per Game', 'Regular-season points allowed per game.', false, tsAll, (t) => t.pa / (t.games || 1), (t) => fmt(t.pa / (t.games || 1)))
  season('s-luck', 'Luckiest Season', 'Actual minus expected H2H wins.', true, tsAll, (t) => t.luck, (t) => signed(t.luck))
  season('s-unluck', 'Unluckiest Season', 'Actual minus expected H2H wins.', false, tsAll, (t) => t.luck, (t) => signed(t.luck), true)
  season('s-score', 'Best Season Score', 'Team Rankings season score.', true, tsDone, (t) => t.seasonScore ?? 0, (t) => (t.seasonScore ?? 0).toFixed(1))
  season('s-highs', 'Most High Scores in a Season', 'Weeks as top scorer.', true, tsAll, (t) => t.highScores, (t) => String(t.highScores))
  const ppgOf = (t: TeamSeason) => t.pf / (t.games || 1)
  const seasonOf = (y: number) => lg.seasons.find((x) => x.year === y)!
  const champs = tsDone.filter((t) => seasonOf(t.season).champion === t.memberId)
  const runPpg = (t: TeamSeason) => { const gs = runGames(t); return gs.reduce((a, x) => a + x.pts, 0) / (gs.length || 1) }
  season('s-run', 'Best Playoff Run', 'Points per game in the playoffs, for teams that reached the semifinals (5th-place game excluded).', true, tsDone.filter((t) => runGames(t).length >= 2), runPpg, (t) => fmt(runPpg(t)))
  season('s-median', 'Best Median Win %', 'Share of weeks beating the league median.', true, tsAll.filter((t) => t.medW + t.medL > 0), (t) => t.medW / (t.medW + t.medL), (t) => `${pct(t.medW, t.medL)} (${record(t.medW, t.medL)})`)
  const mgrSeasons = managementCached(lg)
  const mgrPool = tsAll.filter((t) => mgrSeasons.some((m) => m.season === t.season && m.memberId === t.memberId))
  const mgrOf = (t: TeamSeason) => mgrSeasons.find((m) => m.season === t.season && m.memberId === t.memberId)!
  season('s-mgr', 'Best Manager Score', 'Single-season Manager Score (lineups, waivers and trades, 0–100).', true, mgrPool, (t) => mgrOf(t).managerScore, (t) => mgrOf(t).managerScore.toFixed(0))
  season('s-mgr-low', 'Worst Manager Score', 'Single-season Manager Score (lineups, waivers and trades, 0–100).', false, mgrPool, (t) => mgrOf(t).managerScore, (t) => mgrOf(t).managerScore.toFixed(0), true)

  season('s-ppg-low', 'Worst Points Per Game', 'Regular-season PPG.', false, tsAll, ppgOf, (t) => fmt(ppgOf(t)), true)
  season('s-score-low', 'Worst Season Score', 'Team Rankings season score.', false, tsDone, (t) => t.seasonScore ?? 0, (t) => (t.seasonScore ?? 0).toFixed(1), true)
  const seasonLows = (t: TeamSeason) => regTw.filter((x) => x.season === t.season && x.memberId === t.memberId && x.pts > 0 && x.pts === weekLow[`${x.season}|${x.week}`]).length
  season('s-lows', 'Most Low Scores in a Season', 'Weeks as bottom scorer.', false, tsAll, seasonLows, (t) => String(seasonLows(t)))
  season('s-miss', 'Best Team to Miss the Playoffs', 'Highest regular-season PPG without making the playoffs.', false, tsDone.filter((t) => !t.madePlayoffs), ppgOf, (t) => fmt(ppgOf(t)))
  season('s-bench', 'Most Points Left on the Bench', 'Optimal lineup points minus actual points.', false, mgrPool, (t) => mgrOf(t).benchPts, (t) => fmt(mgrOf(t).benchPts))
  season('s-lineup', 'Most Lineup Losses', 'Losses your best possible lineup would have won.', false, mgrPool, (t) => mgrOf(t).lineupLosses, (t) => String(mgrOf(t).lineupLosses))

  // ---------- Matchup ----------
  const wkCtx = (t: KTW) => `${t.season} W${t.week} vs ${name(t.oppKey)}${t.bracket === 'winners' ? ' (playoffs)' : ''}`
  const weekly = (id: string, title: string, desc: string, positive: boolean, pool: KTW[], f: (t: KTW) => number, asc = false) =>
    add('Matchup', id, title, desc, positive, top(pool, f, asc).map((t) => ({ memberId: t.key, value: f(t), display: fmt(f(t)), context: wkCtx(t), link: `/versus/${t.memberId}/${t.oppId}` })))
  const realTw = tw.filter((t) => t.pts > 0)
  weekly('m-high', 'Most Points in a Matchup', 'Single-week score.', true, realTw, (t) => t.pts)
  weekly('m-low', 'Fewest Points in a Matchup', 'Single-week score.', false, realTw, (t) => t.pts, true)
  weekly('m-blowout', 'Biggest Blowout', 'Margin of victory.', true, realTw.filter((t) => t.pts > t.oppPts), (t) => t.pts - t.oppPts)
  weekly('m-close', 'Closest Win', 'Smallest margin of victory.', true, realTw.filter((t) => t.pts > t.oppPts), (t) => t.pts - t.oppPts, true)
  weekly('m-hiloss', 'Highest Score in a Loss', 'Most points while losing.', false, realTw.filter((t) => t.pts < t.oppPts), (t) => t.pts)
  weekly('m-lowin', 'Lowest Score in a Win', 'Fewest points while winning.', false, realTw.filter((t) => t.pts > t.oppPts), (t) => t.pts, true)
  const weekMedian: Record<string, number> = {}
  for (const key of new Set(regTw.map((t) => `${t.season}-${t.week}`))) {
    const ps = regTw.filter((t) => `${t.season}-${t.week}` === key && t.pts > 0).map((t) => t.pts).sort((a, b) => a - b)
    if (ps.length) weekMedian[key] = (ps[Math.floor((ps.length - 1) / 2)] + ps[Math.ceil((ps.length - 1) / 2)]) / 2
  }
  weekly('m-himed', 'Highest Score Below the Median', 'Most points in a regular-season week that still lost the median game.', false,
    realTw.filter((t) => !t.playoff && t.pts <= (weekMedian[`${t.season}-${t.week}`] ?? -1)), (t) => t.pts)
  const games = lg.games.filter((g) => g.aPts > 0 && g.bPts > 0)
  const gameRow = (g: Game, v: number): RecordRow => {
    const [w, l] = g.aPts >= g.bPts ? [g.a, g.b] : [g.b, g.a]
    return { memberId: kOf(g.season, w), memberId2: kOf(g.season, l), value: v, display: fmt(v), context: `${g.season} W${g.week} · ${fmt(Math.max(g.aPts, g.bPts))}–${fmt(Math.min(g.aPts, g.bPts))}`, link: `/versus/${w}/${l}` }
  }
  add('Matchup', 'm-combined', 'Highest Combined Score', 'Both teams together.', true, top(games, (g) => g.aPts + g.bPts).map((g) => gameRow(g, g.aPts + g.bPts)))
  add('Matchup', 'm-combined-low', 'Lowest Combined Score', 'Both teams together.', false, top(games, (g) => g.aPts + g.bPts, true).map((g) => gameRow(g, g.aPts + g.bPts)))
  // Every started player's score, from the raw Sleeper matchups.
  const pm = playersOf(lg)
  const starts = lg.raw.seasons.flatMap((raw) => {
    const year = Number(raw.league.season), owner = lg.rosterOwner[year]
    return raw.matchups.slice(0, raw.lastScored).flatMap((wk, i) => wk.filter((m) => m.points > 0).flatMap((m) =>
      m.starters.map((pid, k) => ({ season: year, week: i + 1, memberId: owner[m.roster_id], pid, pts: m.starters_points[k] ?? 0 })).filter((x) => x.pid && x.pid !== '0')))
  })
  const startRow = (x: (typeof starts)[number]): RecordRow => ({ memberId: kOf(x.season, x.memberId), value: x.pts, display: fmt(x.pts), context: `${playerName(pm, x.pid)} · ${x.season} W${x.week}`, link: `/player/${x.pid}` })
  add('Matchup', 'm-player', 'Best Single-Player Week', 'Most points by one starter in a week.', true, top(starts, (x) => x.pts).map(startRow))
  add('Matchup', 'm-player-low', 'Worst Starter', 'Fewest points by a player you started (team defenses excluded).', false, top(starts.filter((x) => playerPos(pm, x.pid) !== 'DEF'), (x) => x.pts, true).map(startRow))
  const projSides = gameOdds(lg).flatMap((o) => [
    { o, id: o.g.a, opp: o.g.b, pts: o.g.aPts, exp: o.expA },
    { o, id: o.g.b, opp: o.g.a, pts: o.g.bPts, exp: o.expB },
  ]).filter((x) => x.pts > 0)
  add('Matchup', 'm-overproj', 'Biggest Over-Projection', 'Most points above the pre-game projection.', true,
    top(projSides, (x) => x.pts - x.exp).map((x) => ({ memberId: kOf(x.o.g.season, x.id), value: x.pts - x.exp, display: `+${fmt(x.pts - x.exp)}`, context: `${x.o.g.season} W${x.o.g.week} vs ${name(kOf(x.o.g.season, x.opp))} · ${fmt(x.pts)} vs proj ${fmt(x.exp, 1)}`, link: `/versus/${x.id}/${x.opp}` })))
  // Head-to-head series (playoffs included); a series needs 4+ meetings to count.
  const h2h: Record<string, { w: number; l: number; t: number }> = {}
  for (const t of tw.filter((x) => x.pts > 0 || x.oppPts > 0)) {
    if (t.key > t.oppKey) continue
    const h = (h2h[`${t.key}~${t.oppKey}`] ??= { w: 0, l: 0, t: 0 })
    if (t.pts > t.oppPts) h.w++; else if (t.pts < t.oppPts) h.l++; else h.t++
  }
  const series = Object.entries(h2h).filter(([, h]) => h.w + h.l + h.t >= 4).map(([k, h]) => {
    const [a, b] = k.split('~')
    return h.w >= h.l ? { id: a, opp: b, w: h.w, l: h.l, t: h.t } : { id: b, opp: a, w: h.l, l: h.w, t: h.t }
  })
  add('Matchup', 'm-series', 'Most Dominant Series', 'Best record against one opponent (4+ meetings, playoffs included).', true,
    top(series, (x) => x.w / (x.w + x.l + x.t || 1)).map((x) => ({ memberId: x.id, value: x.w / (x.w + x.l + x.t || 1), display: record(x.w, x.l, x.t), context: `vs ${name(x.opp)} · ${x.w + x.l + x.t} meetings`, link: `/versus/${franchiseOf(x.id)}/${franchiseOf(x.opp)}` })))

  add('Matchup', 'm-intense', 'Most Intense Rivalry', 'Rivalry intensity (0–100): playoff stakes, games played, close games, series balance and drama.', true,
    top(rivalries(lg).filter((r) => !r.archived), (r) => r.score).map((r) => ({ memberId: r.a, memberId2: r.b, value: r.score, display: fmt(r.score, 0), context: `${record(r.aW, r.bW, r.ties)} series · ${r.games} meetings${r.tags.length ? ` · ${r.tags.slice(0, 2).join(', ')}` : ''}`, link: `/versus/${r.a}/${r.b}` })))
  const benchWeeks = managementCached(lg).filter((m) => m.worstBench)
  add('Matchup', 'm-bench', 'Most Points Left on the Bench', 'Optimal lineup points minus actual points in one week.', false,
    top(benchWeeks, (m) => m.worstBench!.pts).map((m) => ({ memberId: kOf(m.season, m.memberId), value: m.worstBench!.pts, display: fmt(m.worstBench!.pts), context: `${m.season} W${m.worstBench!.week}`, link: `/season/${m.season}/team/${m.memberId}` })))

  // ---------- Elo ----------
  const elo = franchiseElo(lg)
  // Each manager's own stretch of their franchise's Elo history.
  const eloRuns = Object.keys(elo.history).flatMap((fid) => {
    const runs = tenures(lg, fid)
    if (!runs.length) return [{ key: fid, fid, pts: elo.history[fid] }]
    return runs.map((t) => ({ key: kOf(t.from, fid), fid, pts: elo.history[fid].filter((p) => p.season >= t.from && p.season <= t.to) }))
  }).filter((x) => x.pts.some((p) => p.week > 0))
  const extreme = <P extends { rating: number; week: number }>(pts: P[], sign: 1 | -1) => pts.filter((p) => p.week > 0).reduce((a, p) => (sign * (p.rating - a.rating) > 0 ? p : a))
  const peakOf = Object.fromEntries(eloRuns.map((x) => [x.key, extreme(x.pts, 1)]))
  const lowOf = Object.fromEntries(eloRuns.map((x) => [x.key, extreme(x.pts, -1)]))
  const when = (p: { season: number; week: number }) => (p.week ? `${p.season} W${p.week}` : `${p.season} start`)
  add('League', 'elo-peak', 'Highest Peak Elo', 'Best Elo rating ever reached.', true,
    top(eloRuns, (x) => peakOf[x.key].rating).map((x) => ({ memberId: x.key, value: peakOf[x.key].rating, display: String(peakOf[x.key].rating), context: when(peakOf[x.key]), link: `/member/${x.fid}` })))
  add('League', 'elo-low', 'Lowest Elo Ever', 'Worst Elo rating ever reached.', false,
    top(eloRuns, (x) => lowOf[x.key].rating, true).map((x) => ({ memberId: x.key, value: lowOf[x.key].rating, display: String(lowOf[x.key].rating), context: when(lowOf[x.key]), link: `/member/${x.fid}` })))
  const eloIds = Object.keys(elo.history)
  const seasonSwing = eloIds.flatMap((fid) => [...new Set(elo.history[fid].map((p) => p.season))].map((y) => {
    const h = elo.history[fid].filter((p) => p.season === y)
    return { id: kOf(y, fid), fid, y, d: h.at(-1)!.rating - h[0].rating }
  }))
  add('Season', 'elo-rise', 'Biggest Elo Rise in a Season', 'Elo gained from the start of a season to the end (or to date, for the season in progress).', true,
    top(seasonSwing, (x) => x.d).filter((x) => x.d > 0).map((x) => ({ memberId: x.id, value: x.d, display: `+${x.d}`, context: `${x.y}${inProgress.has(x.y) ? ' (in progress)' : ''}`, link: `/season/${x.y}/team/${x.fid}` })))
  add('Season', 'elo-fall', 'Biggest Elo Drop in a Season', 'Elo lost from the start of a season to the end (or to date, for the season in progress).', false,
    top(seasonSwing, (x) => x.d, true).filter((x) => x.d < 0).map((x) => ({ memberId: x.id, value: x.d, display: String(x.d), context: `${x.y}${inProgress.has(x.y) ? ' (in progress)' : ''}`, link: `/season/${x.y}/team/${x.fid}` })))
  const weeksAtTop: Record<string, number> = {}
  const allKeys = [...new Set(Object.values(elo.history).flat().filter((p) => p.week > 0).map((p) => p.season * 100 + p.week))]
  for (const k of allKeys) {
    const pts = eloIds.map((id) => ({ id, r: elo.history[id].find((p) => p.season * 100 + p.week === k)?.rating })).filter((x) => x.r != null)
    const best = pts.sort((a, b) => b.r! - a.r!)[0]
    if (best) { const key = kOf(Math.floor(k / 100), best.id); weeksAtTop[key] = (weeksAtTop[key] ?? 0) + 1 }
  }
  add('League', 'elo-top', 'Most Weeks as No. 1 in Elo', 'Weeks holding the league\'s top Elo rating.', true,
    top(Object.keys(weeksAtTop), (id) => weeksAtTop[id]).map((id) => ({ memberId: id, value: weeksAtTop[id], display: String(weeksAtTop[id]), context: `${weeksAtTop[id]} of ${allKeys.length} weeks`, link: `/member/${franchiseOf(id)}` })))

  // ---------- Upsets ----------
  const odds = gameOdds(lg).filter((o) => o.winner)
  const pctStr = (p: number) => `${Math.round(p * 100)}%`
  const oddsCtx = (o: GameOdds, side: string) =>
    `${o.g.season} ${o.g.playoff ? `playoffs W${o.g.week}` : `W${o.g.week}`} vs ${name(kOf(o.g.season, side === o.winner ? o.loser! : o.winner!))} · proj ${fmt(side === o.g.a ? o.expA : o.expB, 1)}–${fmt(side === o.g.a ? o.expB : o.expA, 1)}`
  add('Matchup', 'm-upset', 'Biggest Upsets', `Wins with the lowest pre-game win chance (${UPSET_TIP}).`, true,
    top(odds, (o) => o.pWinner, true).map((o) => ({ memberId: kOf(o.g.season, o.winner!), value: o.pWinner, display: `${pctStr(o.pWinner)} chance`, context: oddsCtx(o, o.winner!), link: `/versus/${o.winner}/${o.loser}` })))
  add('Matchup', 'm-choke', 'Biggest Chokes', `Losses as the heaviest pre-game favorite (${UPSET_TIP}).`, false,
    top(odds, (o) => 1 - o.pWinner).map((o) => ({ memberId: kOf(o.g.season, o.loser!), value: 1 - o.pWinner, display: `${pctStr(1 - o.pWinner)} favorite`, context: oddsCtx(o, o.loser!), link: `/versus/${o.loser}/${o.winner}` })))

  const ids = cr.map((r) => r.key)

  // ---------- Playoffs ----------
  const poTw = realTw.filter((t) => t.bracket === 'winners' && t.place !== 5)
  const poWeekly = (id: string, title: string, desc: string, positive: boolean, pool: KTW[], f: (t: KTW) => number, asc = false) =>
    add('Playoffs', id, title, desc, positive, top(pool, f, asc).map((t) => ({ memberId: t.key, value: f(t), display: fmt(f(t)), context: `${t.season} W${t.week} vs ${name(t.oppKey)}${t.place === 1 ? ' (final)' : ''}`, link: `/versus/${t.memberId}/${t.oppId}` })))
  careerOf(crPo, 'popct', 'Best Playoff Win Percentage', 'Winners-bracket record. Needs 3+ playoff games.', true, poPct, (r) => pct(r.playoffW, r.playoffL))
  const finals = poTw.filter((t) => t.place === 1)
  const finalRec = (id: string) => { const f = finals.filter((t) => t.key === id); return { w: f.filter((t) => t.pts > t.oppPts).length, l: f.filter((t) => t.pts < t.oppPts).length, years: f.map((t) => t.season) } }
  const finalIds = [...new Set(finals.map((t) => t.key))]
  add('Playoffs', 'po-finals', 'Most Championship Game Appearances', 'Trips to the title game.', true,
    top(finalIds, (id) => finals.filter((t) => t.key === id).length).map((id) => { const f = finalRec(id); return { memberId: id, value: f.w + f.l, display: String(f.w + f.l), context: `${record(f.w, f.l)} · ${years(f.years)}`, link: `/member/${franchiseOf(id)}` } }))
  const bridesmaid = finalIds.filter((id) => finalRec(id).l > 0)
  add('Playoffs', 'po-finals-low', 'Most Championship Game Losses', 'Title games lost.', false,
    top(bridesmaid, (id) => finalRec(id).l).map((id) => { const f = finalRec(id); return { memberId: id, value: f.l, display: String(f.l), context: `${record(f.w, f.l)} in finals`, link: `/member/${franchiseOf(id)}` } }))
  poWeekly('po-low', 'Fewest Points in a Playoff Game', 'Single winners-bracket score.', false, poTw, (t) => t.pts, true)
  poWeekly('po-hiloss', 'Highest Score in a Playoff Loss', 'Most points while getting knocked out.', false, poTw.filter((t) => t.pts < t.oppPts), (t) => t.pts)
  const poOdds = odds.filter((o) => o.g.bracket === 'winners')
  add('Playoffs', 'po-upset', 'Biggest Playoff Upset', `Playoff wins with the lowest pre-game win chance (${UPSET_TIP}).`, true,
    top(poOdds, (o) => o.pWinner, true).map((o) => ({ memberId: kOf(o.g.season, o.winner!), value: o.pWinner, display: `${pctStr(o.pWinner)} chance`, context: oddsCtx(o, o.winner!), link: `/versus/${o.winner}/${o.loser}` })))
  add('Playoffs', 'po-choke', 'Biggest Playoff Choke', `Playoff losses as the heaviest pre-game favorite (${UPSET_TIP}).`, false,
    top(poOdds, (o) => 1 - o.pWinner).map((o) => ({ memberId: kOf(o.g.season, o.loser!), value: 1 - o.pWinner, display: `${pctStr(1 - o.pWinner)} favorite`, context: oddsCtx(o, o.loser!), link: `/versus/${o.loser}/${o.winner}` })))
  const seedOf = (t: TeamSeason) => t.regRank

  // ---------- Front Office ----------
  const seasonDone = (y: number) => !inProgress.has(y)
  const sides = pm.trades.flatMap((t) => t.sides.map((sd) => ({ t, sd, key: kOf(t.season, sd.memberId) })))
  const tradeCtx = (x: (typeof sides)[number]) => {
    const other = x.t.sides.filter((o) => o !== x.sd).map((o) => name(kOf(x.t.season, o.memberId))).join(', ')
    const got = [...x.sd.gets.map((id) => playerName(pm, id)), ...x.sd.picksIn].slice(0, 3).join(', ')
    return `${x.t.season} W${x.t.week} with ${other} · got ${got || 'nothing'}`
  }
  const tradeRow = (x: (typeof sides)[number]): RecordRow => ({ memberId: x.key, value: x.sd.value, display: signed(x.sd.value), context: tradeCtx(x), link: '/butterfly' })
  add('Front Office', 'fo-trade', 'Best Trade', 'Started points from players acquired minus started points of players sent away.', true, top(sides, (x) => x.sd.value).filter((x) => x.sd.value > 0).map(tradeRow))
  add('Front Office', 'fo-trade-low', 'Worst Trade', 'Started points from players acquired minus started points of players sent away.', false, top(sides, (x) => x.sd.value, true).filter((x) => x.sd.value < 0).map(tradeRow))
  const moveCtx = (m: Move) => `${playerName(pm, m.playerId)} · ${m.season} W${m.week}${m.bid ? ` · $${m.bid}` : ''}`
  add('Front Office', 'fo-pickup', 'Best Waiver Pickup', 'Lineup points a waiver or free-agent add gained, minus what the drop cost.', true,
    top(pm.moves, (m) => m.value).map((m) => ({ memberId: kOf(m.season, m.memberId), value: m.value, display: signed(m.value), context: moveCtx(m), link: `/player/${m.playerId}` })))
  const busts = pm.moves.filter((m) => (m.bid ?? 0) > 0 && m.gain < 10 && seasonDone(m.season))
  add('Front Office', 'fo-faab-low', 'Biggest FAAB Bust', 'Most FAAB spent on a pickup that added under 10 lineup points.', false,
    top(busts, (m) => m.bid!).map((m) => ({ memberId: kOf(m.season, m.memberId), value: m.bid!, display: `$${m.bid}`, context: `${playerName(pm, m.playerId)} · ${m.season} W${m.week} · +${fmt(m.gain)} pts`, link: `/player/${m.playerId}` })))
  const graded = pm.picks.filter((p) => !p.pending)
  const pickRow = (p: Pick): RecordRow => ({ memberId: kOf(p.season, p.memberId), value: p.surplus, display: signed(p.surplus), context: `${playerName(pm, p.playerId)} · ${p.season} R${p.round} #${p.pickNo}`, link: `/player/${p.playerId}` })
  add('Front Office', 'fo-steal', 'Best Draft Steal', 'Value over replacement minus what the round normally returns.', true, top(graded.filter((p) => !p.keeper), (p) => p.surplus).map(pickRow))
  add('Front Office', 'fo-bust', 'Biggest Draft Bust', 'Value over replacement minus what the round normally returns.', false, top(graded.filter((p) => !p.keeper), (p) => p.surplus, true).map(pickRow))
  add('Front Office', 'fo-keeper', 'Best Keeper', 'Keeper surplus: value minus what the round it cost normally returns.', true, top(graded.filter((p) => p.keeper), (p) => p.surplus).map(pickRow))
  add('Front Office', 'fo-keeper-low', 'Worst Keeper', 'Keeper surplus: value minus what the round it cost normally returns.', false, top(graded.filter((p) => p.keeper), (p) => p.surplus, true).map(pickRow))
  add('Front Office', 'fo-drop', 'Costliest Drop', 'Lineup points you would have gained by keeping a player you cut.', false,
    top(pm.drops, (d) => d.after).filter((d) => d.after > 0).map((d) => ({ memberId: kOf(d.season, d.memberId), value: d.after, display: fmt(d.after), context: `${playerName(pm, d.playerId)} · ${d.season} W${d.week}`, link: `/player/${d.playerId}` })))
  const moveCount: Record<string, number> = {}
  for (const m of pm.moves) moveCount[`${m.season}|${m.memberId}`] = (moveCount[`${m.season}|${m.memberId}`] ?? 0) + 1
  const tradeCount: Record<string, number> = {}
  for (const x of sides) tradeCount[x.key] = (tradeCount[x.key] ?? 0) + 1
  const movesOf = (t: TeamSeason) => moveCount[`${t.season}|${t.memberId}`] ?? 0
  add('Front Office', 'fo-active', 'Most Pickups in a Season', 'Waiver and free-agent adds.', true,
    top(tsAll, movesOf).map((t) => ({ memberId: tk(t), value: movesOf(t), display: String(movesOf(t)), context: ctx(t), link: `/season/${t.season}/team/${t.memberId}` })))
  add('Front Office', 'fo-asleep', 'Fewest Pickups in a Season', 'Waiver and free-agent adds in a completed season. Asleep at the wheel.', false,
    top(tsDone, movesOf, true).map((t) => ({ memberId: tk(t), value: movesOf(t), display: String(movesOf(t)), context: ctx(t), link: `/season/${t.season}/team/${t.memberId}` })))
  add('Front Office', 'fo-trades', 'Most Trades', 'Career trades made.', true,
    top(ids, (id) => tradeCount[id] ?? 0).filter((id) => tradeCount[id]).map((id) => ({ memberId: id, value: tradeCount[id], display: String(tradeCount[id]), context: `${signed(sides.filter((x) => x.key === id).reduce((a, x) => a + x.sd.value, 0))} net pts`, link: `/member/${franchiseOf(id)}` })))
  const waiverNet = (id: string) => pm.moves.filter((m) => kOf(m.season, m.memberId) === id).reduce((a, m) => a + m.value, 0)
  add('Front Office', 'fo-waiver', 'Best Waiver Wire Career', 'Total lineup points gained from pickups.', true,
    top(ids, waiverNet).map((id) => ({ memberId: id, value: waiverNet(id), display: signed(waiverNet(id)), context: `${pm.moves.filter((m) => kOf(m.season, m.memberId) === id).length} adds`, link: `/member/${franchiseOf(id)}` })))
  const haul: Record<string, number> = {}
  for (const m of pm.moves) haul[`${m.season}|${m.memberId}`] = (haul[`${m.season}|${m.memberId}`] ?? 0) + m.value
  const haulOf = (t: TeamSeason) => haul[`${t.season}|${t.memberId}`] ?? 0
  add('Front Office', 'fo-haul', 'Best Single-Season Waiver Haul', 'Lineup points gained from pickups in one season.', true,
    top(tsAll, haulOf).filter((t) => haulOf(t) > 0).map((t) => ({ memberId: tk(t), value: haulOf(t), display: signed(haulOf(t)), context: `${ctx(t)} · ${movesOf(t)} adds`, link: `/season/${t.season}/team/${t.memberId}` })))
  // Churn: distinct players on the roster in any scored week (drafted, added or traded for).
  const rostered: Record<string, Set<string>> = {}
  for (const w of pm.weeks) (rostered[`${w.season}|${w.memberId}`] ??= new Set()).add(w.playerId)
  const churnOf = (t: TeamSeason) => rostered[`${t.season}|${t.memberId}`]?.size ?? 0
  add('Front Office', 'fo-churn', 'Most Players Rostered in a Season', 'Different players on your roster in any week: drafted, added or traded for.', true,
    top(tsAll, churnOf).map((t) => ({ memberId: tk(t), value: churnOf(t), display: String(churnOf(t)), context: ctx(t), link: `/season/${t.season}/team/${t.memberId}` })))
  const pairTrades: Record<string, number> = {}
  for (const t of pm.trades) {
    const ms = [...new Set(t.sides.map((sd) => kOf(t.season, sd.memberId)))].sort()
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) pairTrades[`${ms[i]}|${ms[j]}`] = (pairTrades[`${ms[i]}|${ms[j]}`] ?? 0) + 1
  }
  add('Front Office', 'fo-partners', 'Most Trades Between Two Teams', "The league's favorite trading partners.", true,
    top(Object.entries(pairTrades), ([, n]) => n).map(([k, n]) => { const [a, b] = k.split('|'); return { memberId: a, memberId2: b, value: n, display: String(n), context: `${name(a)} ↔ ${name(b)}`, link: `/versus/${franchiseOf(a)}/${franchiseOf(b)}` } }))

  // ---------- Streaks & droughts ----------
  const members = cr.map((r) => r.key)
  const streakRows = (pred: (t: KTW) => boolean, pool: KTW[]) =>
    members.flatMap((id) => runs(pool.filter((t) => t.key === id), pred).map((r) => ({ memberId: id, value: r.len, display: String(r.len), context: `${r.from} → ${r.to}${r.active ? ' (active)' : ''}` })))
  const ordered = [...regTw].sort((a, b) => a.season - b.season || a.week - b.week)
  add('Streaks & Droughts', 'st-win', 'Longest Winning Streak', 'Consecutive regular-season H2H wins.', true, top(streakRows((t) => t.pts > t.oppPts, ordered), (r) => r.value))
  add('Streaks & Droughts', 'st-loss', 'Longest Losing Streak', 'Consecutive regular-season H2H losses.', false, top(streakRows((t) => t.pts < t.oppPts, ordered), (r) => r.value))
  const medianOf: Record<string, number> = {}
  for (const key of new Set(ordered.map((t) => `${t.season}-${t.week}`))) {
    const pts = ordered.filter((t) => `${t.season}-${t.week}` === key).map((t) => t.pts).sort((a, b) => a - b)
    medianOf[key] = (pts[Math.floor((pts.length - 1) / 2)] + pts[Math.ceil((pts.length - 1) / 2)]) / 2
  }
  const aboveMed = (t: KTW) => t.pts > medianOf[`${t.season}-${t.week}`]
  const allOrdered = [...tw].filter((t) => t.pts > 0).sort((a, b) => a.season - b.season || a.week - b.week)
  const vsRows = members.flatMap((id) => members.filter((o) => o !== id).flatMap((o) =>
    runs(allOrdered.filter((t) => t.key === id && t.oppKey === o), (t) => t.pts > t.oppPts).map((r) => ({ memberId: id, value: r.len, display: String(r.len), context: `vs ${name(o)} · ${r.from} → ${r.to}${r.active ? ' (active)' : ''}`, link: `/versus/${franchiseOf(id)}/${franchiseOf(o)}` }))))
  add('Streaks & Droughts', 'st-vs', 'Longest Win Streak vs One Opponent', 'Consecutive wins over the same team, playoffs included.', true, top(vsRows, (r) => r.value))
  // Like the career playoff record, the 5th-place game doesn't count.
  const playoffOrdered = allOrdered.filter((t) => t.bracket === 'winners' && t.place !== 5)
  add('Streaks & Droughts', 'st-pwin', 'Longest Playoff Win Streak', 'Consecutive winners-bracket wins, across seasons.', true, top(streakRows((t) => t.pts > t.oppPts, playoffOrdered), (r) => r.value))
  // Weekly finish among all teams (1 = top scorer), so streaks stay fair as league scoring changes.
  const weekRank: Record<string, number> = {}
  for (const key of new Set(ordered.map((t) => `${t.season}-${t.week}`))) {
    const wk = ordered.filter((t) => `${t.season}-${t.week}` === key && t.pts > 0)
    for (const t of wk) weekRank[`${key}-${t.memberId}`] = 1 + wk.filter((o) => o.pts > t.pts).length
  }
  const rankIn = (t: KTW) => weekRank[`${t.season}-${t.week}-${t.memberId}`] ?? 99
  const teamsIn = (t: KTW) => ordered.filter((o) => o.season === t.season && o.week === t.week && o.pts > 0).length
  add('Streaks & Droughts', 'st-top3', 'Longest Top-3 Scoring Streak', 'Consecutive regular-season weeks as one of the 3 highest scorers.', true, top(streakRows((t) => rankIn(t) <= 3, ordered.filter((t) => t.pts > 0)), (r) => r.value))
  add('Streaks & Droughts', 'st-ploss', 'Longest Playoff Losing Streak', 'Consecutive winners-bracket losses, across seasons.', false, top(streakRows((t) => t.pts < t.oppPts, playoffOrdered), (r) => r.value))
  add('Streaks & Droughts', 'st-bot3', 'Longest Bottom-3 Scoring Streak', 'Consecutive regular-season weeks as one of the 3 lowest scorers.', false, top(streakRows((t) => rankIn(t) > teamsIn(t) - 3, ordered.filter((t) => t.pts > 0)), (r) => r.value))
  add('Streaks & Droughts', 'st-nohigh', 'Longest Streak Without a Weekly High Score', 'Consecutive regular-season weeks without the top score of the week.', false, top(streakRows((t) => rankIn(t) !== 1, ordered.filter((t) => t.pts > 0)), (r) => r.value))
  add('Streaks & Droughts', 'st-nolow', 'Longest Streak Without a Weekly Low Score', 'Consecutive regular-season weeks without the bottom score of the week.', true, top(streakRows((t) => rankIn(t) !== teamsIn(t), ordered.filter((t) => t.pts > 0)), (r) => r.value))
  add('Streaks & Droughts', 'st-med', 'Longest Streak Beating the Median', 'Consecutive weeks above the league median.', true, top(streakRows(aboveMed, ordered), (r) => r.value))
  add('Streaks & Droughts', 'st-med-low', 'Longest Streak Below the Median', 'Consecutive weeks at or below the median.', false, top(streakRows((t) => !aboveMed(t), ordered), (r) => r.value))
  const seasonRuns = (pred: (t: TeamSeason) => boolean) =>
    members.flatMap((id) => {
      const seq = [...lg.seasons].reverse().filter((s) => s.complete).map((s) => ({ s: s.year, t: s.teamSeasons.find((t) => tk(t) === id) }))
      const out: RecordRow[] = []
      let len = 0, from = 0
      seq.forEach((x, i) => {
        if (x.t && pred(x.t)) { if (!len) from = x.s; len++ }
        if (!(x.t && pred(x.t)) || i === seq.length - 1) {
          if (len) out.push({ memberId: id, value: len, display: `${len} season${len > 1 ? 's' : ''}`, context: `${from} → ${from + len - 1}` })
          len = 0
        }
      })
      return out
    })
  add('Streaks & Droughts', 'st-po', 'Consecutive Playoff Appearances', 'Back-to-back winners-bracket trips.', true, top(seasonRuns((t) => t.madePlayoffs), (r) => r.value))
  add('Streaks & Droughts', 'st-nopo', 'Playoff Drought', 'Consecutive seasons missing the playoffs.', false, top(seasonRuns((t) => !t.madePlayoffs), (r) => r.value))

  return defs
}


/** Sum over a manager's own seasons (the list is already filtered to them). */
function careerSum(ts: TeamSeason[], f: (t: TeamSeason) => number) {
  return ts.reduce((a, t) => a + f(t), 0)
}
const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n)

function runs<T extends TeamWeek>(seq: T[], pred: (t: T) => boolean) {
  const out: { len: number; from: string; to: string; active: boolean }[] = []
  let len = 0, start: T | null = null
  seq.forEach((t, i) => {
    if (pred(t)) { if (!len) start = t; len++ }
    const end = !pred(t) || i === seq.length - 1
    if (end && len) {
      const last = pred(t) ? t : seq[i - 1]
      out.push({ len, from: `${start!.season} W${start!.week}`, to: `${last.season} W${last.week}`, active: pred(t) && i === seq.length - 1 })
      len = 0
    }
  })
  return out
}

/** Members holding the #1 spot (ties included) and top-25 appearances per record. */
export function recordHolders(defs: RecordDef[]) {
  const t: Record<string, { pos: number; neg: number; posTop: number; negTop: number }> = {}
  for (const d of defs) {
    const best = d.rows[0]?.value
    d.rows.forEach((r, i) => {
      for (const id of [r.memberId, r.memberId2]) {
        if (!id) continue
        const x = (t[id] ??= { pos: 0, neg: 0, posTop: 0, negTop: 0 })
        if (i < 3) { if (d.positive) x.posTop++; else x.negTop++ }
        if (r.value === best) { if (d.positive) x.pos++; else x.neg++ }
      }
    })
  }
  return t
}
