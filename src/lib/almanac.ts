// Almanac: records held by league seasons rather than managers. Every row is a year
// (or a week within a year), ranked against every other season in league history.
import { fmt, type League } from './stats'
import { gameOdds, UPSET_LINE } from './upsets'
import { playersOf } from './players'

export interface AlmanacRow { season: number; value: number; display: string; context: string; link: string }
export interface AlmanacDef { id: string; group: AlmanacGroup; title: string; desc: string; rows: AlmanacRow[] }
export const ALMANAC_GROUPS = ['Scoring', 'Competition', 'Transactions', 'Parity'] as const
export type AlmanacGroup = (typeof ALMANAC_GROUPS)[number]

const sd = (xs: number[]) => {
  const m = xs.reduce((a, x) => a + x, 0) / (xs.length || 1)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length || 1))
}

export function buildAlmanac(lg: League): AlmanacDef[] {
  const defs: AlmanacDef[] = []
  // Seasons with at least one scored regular-season week; an unfinished year is flagged in its context.
  const seasons = lg.seasons.filter((s) => lg.games.some((g) => g.season === s.year && !g.playoff && g.aPts + g.bPts > 0))
  const tag = (year: number) => (seasons.find((s) => s.year === year)?.complete ? '' : ' · in progress')
  const reg = (year: number) => lg.games.filter((g) => g.season === year && !g.playoff && g.aPts + g.bPts > 0)
  const weeks = (year: number) => [...new Set(reg(year).map((g) => g.week))]
  const scores = (year: number) => reg(year).flatMap((g) => [g.aPts, g.bPts])
  const margins = (year: number) => reg(year).map((g) => Math.abs(g.aPts - g.bPts))
  const link = (year: number) => `/season/${year}`

  // One card ranking each season by f; `ctx` adds a supporting line.
  const yearly = (group: AlmanacGroup, id: string, title: string, desc: string, f: (y: number) => number, show: (v: number) => string, ctx: (y: number) => string, asc = false) => {
    const rows = seasons.map((s) => ({ season: s.year, value: f(s.year) }))
      .filter((r) => Number.isFinite(r.value))
      .sort((a, b) => (asc ? a.value - b.value : b.value - a.value))
      .map((r) => ({ ...r, display: show(r.value), context: ctx(r.season) + tag(r.season), link: link(r.season) }))
    defs.push({ id, group, title, desc, rows })
  }
  // One card ranking individual weeks (labelled by season and week).
  const weekly = (group: AlmanacGroup, id: string, title: string, desc: string, items: { season: number; week: number; value: number; ctx: string }[], show: (v: number) => string, asc = false) => {
    const rows = [...items].sort((a, b) => (asc ? a.value - b.value : b.value - a.value)).slice(0, 25)
      .map((r) => ({ season: r.season, value: r.value, display: show(r.value), context: `Week ${r.week}${tag(r.season)}`, link: link(r.season) }))
    defs.push({ id, group, title, desc, rows })
  }
  const avg = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / (xs.length || 1)
  const pts = (v: number) => fmt(v, 1)
  const n = (v: number) => v.toLocaleString()
  const gamesCtx = (y: number) => `${reg(y).length} games`

  // ---------- Scoring ----------
  const ppg = (y: number) => avg(scores(y))
  yearly('Scoring', 'ppg-high', 'Highest-Scoring Season', 'Average points per team per regular-season game.', ppg, pts, (y) => `${weeks(y).length} weeks`)
  yearly('Scoring', 'ppg-low', 'Lowest-Scoring Season', 'Average points per team per regular-season game.', ppg, pts, (y) => `${weeks(y).length} weeks`, true)
  const weekAvgs = seasons.flatMap((s) => weeks(s.year).map((w) => {
    const xs = reg(s.year).filter((g) => g.week === w).flatMap((g) => [g.aPts, g.bPts])
    return { season: s.year, week: w, value: avg(xs), ctx: `${s.year}` }
  }))
  weekly('Scoring', 'week-high', 'Highest-Scoring Week', 'League-wide average score in a single regular-season week.', weekAvgs, pts)
  weekly('Scoring', 'week-low', 'Lowest-Scoring Week', 'League-wide average score in a single regular-season week.', weekAvgs, pts, true)
  yearly('Scoring', 'boom', 'Most 150-Point Games', 'Regular-season team scores of 150 or more.', (y) => scores(y).filter((x) => x >= 150).length, n, gamesCtx)
  yearly('Scoring', 'dud', 'Most Sub-80 Games', 'Regular-season team scores under 80.', (y) => scores(y).filter((x) => x < 80).length, n, gamesCtx)
  const teamPpg = (y: number) => (seasons.find((s) => s.year === y)?.teamSeasons ?? []).filter((t) => t.games).map((t) => t.pf / t.games)
  yearly('Scoring', 'spread-low', 'Most Even Scoring', 'Smallest spread (standard deviation) of team points per game.', (y) => sd(teamPpg(y)), (v) => `±${fmt(v, 1)}`, (y) => `${fmt(Math.max(...teamPpg(y)) - Math.min(...teamPpg(y)), 1)} PPG top to bottom`, true)
  yearly('Scoring', 'spread-high', 'Most Lopsided Scoring', 'Largest spread (standard deviation) of team points per game.', (y) => sd(teamPpg(y)), (v) => `±${fmt(v, 1)}`, (y) => `${fmt(Math.max(...teamPpg(y)) - Math.min(...teamPpg(y)), 1)} PPG top to bottom`)

  // ---------- Competition ----------
  yearly('Competition', 'close', 'Most Nail-Biters', 'Regular-season games decided by under 5 points.', (y) => margins(y).filter((m) => m < 5).length, n, gamesCtx)
  yearly('Competition', 'blowouts', 'Most Blowouts', 'Regular-season games decided by 50 or more points.', (y) => margins(y).filter((m) => m >= 50).length, n, gamesCtx)
  yearly('Competition', 'margin-low', 'Closest Season', 'Smallest average margin of victory.', (y) => avg(margins(y)), pts, gamesCtx, true)
  yearly('Competition', 'margin-high', 'Least Competitive Season', 'Largest average margin of victory.', (y) => avg(margins(y)), pts, gamesCtx)
  const winGap = (y: number) => { const ts = seasons.find((s) => s.year === y)?.teamSeasons ?? []; const w = ts.map((t) => t.wins + t.ties / 2); return Math.max(...w) - Math.min(...w) }
  yearly('Competition', 'standings-tight', 'Tightest Standings', 'Fewest wins separating first and last place.', winGap, (v) => `${fmt(v, v % 1 ? 1 : 0)} wins`, (y) => `${seasons.find((s) => s.year === y)?.teams ?? 0} teams`, true)
  const odds = gameOdds(lg).filter((o) => o.winner && !o.g.playoff)
  const upsets = (y: number) => odds.filter((o) => o.g.season === y && o.pWinner < UPSET_LINE).length
  yearly('Competition', 'upsets', 'Most Chaotic Season', `Regular-season upsets: winners given under ${Math.round(UPSET_LINE * 100)}% before kickoff.`, upsets, n, (y) => `${fmt((upsets(y) / (reg(y).length || 1)) * 100, 0)}% of games`)

  // ---------- Transactions ----------
  const pm = playersOf(lg)
  const moves = (y: number) => pm.moves.filter((m) => m.season === y)
  const trades = (y: number) => pm.trades.filter((t) => t.season === y)
  const perWeek = (y: number) => moves(y).length / (weeks(y).length || 1)
  yearly('Transactions', 'moves-high', 'Busiest Waiver Wire', 'Waiver and free-agent pickups per week.', perWeek, (v) => fmt(v, 1), (y) => `${n(moves(y).length)} pickups`)
  yearly('Transactions', 'moves-low', 'Quietest Waiver Wire', 'Waiver and free-agent pickups per week.', perWeek, (v) => fmt(v, 1), (y) => `${n(moves(y).length)} pickups`, true)
  yearly('Transactions', 'trades-high', 'Most Trades', 'Completed trades in a season.', (y) => trades(y).length, n, (y) => `${trades(y).reduce((a, t) => a + t.sides.length, 0)} sides`)
  yearly('Transactions', 'trades-low', 'Trade Drought', 'Fewest completed trades in a season.', (y) => trades(y).length, n, (y) => `${weeks(y).length} weeks`, true)
  const faab = (y: number) => moves(y).reduce((a, m) => a + (m.bid ?? 0), 0)
  yearly('Transactions', 'faab', 'Biggest Spending Spree', 'Total FAAB spent on winning bids.', faab, (v) => `$${n(v)}`, (y) => `${moves(y).filter((m) => m.bid).length} winning bids`)
  const maxBid = (y: number) => Math.max(0, ...moves(y).map((m) => m.bid ?? 0))
  yearly('Transactions', 'bid', 'Priciest Pickup', 'Largest single winning FAAB bid of the season.', maxBid, (v) => `$${n(v)}`, (y) => { const m = moves(y).find((x) => (x.bid ?? 0) === maxBid(y)); return m ? `${pm.info[m.playerId]?.name ?? 'Unknown'} · Week ${m.week}` : '' })
  const weekMoves = seasons.flatMap((s) => {
    const by: Record<number, number> = {}
    for (const m of moves(s.year)) by[m.week] = (by[m.week] ?? 0) + 1
    return Object.entries(by).map(([w, v]) => ({ season: s.year, week: +w, value: v, ctx: `${s.year}` }))
  })
  weekly('Transactions', 'week-moves', 'Wildest Waiver Week', 'Most pickups across the league in a single week.', weekMoves, n)

  // ---------- Parity ----------
  const topScorers = (y: number) => new Set(weeks(y).map((w) => {
    const sides = reg(y).filter((g) => g.week === w).flatMap((g) => [[g.a, g.aPts], [g.b, g.bPts]] as const)
    return [...sides].sort((a, b) => b[1] - a[1])[0][0]
  })).size
  yearly('Parity', 'top-scorers', 'Most Weekly Top Scorers', 'Different teams that posted the high score of a week.', topScorers, n, (y) => `of ${seasons.find((s) => s.year === y)?.teams ?? 0} teams`)
  // Weeks where the two best scores of the week met head-to-head.
  const unlucky = (y: number) => weeks(y).filter((w) => {
    const gs = reg(y).filter((g) => g.week === w)
    const all = gs.flatMap((g) => [g.aPts, g.bPts]).sort((a, b) => b - a)
    return gs.some((g) => Math.max(g.aPts, g.bPts) === all[0] && Math.min(g.aPts, g.bPts) === all[1])
  }).length
  yearly('Parity', 'unlucky', 'Unluckiest Season', "Weeks the league's two highest scorers played each other.", unlucky, n, (y) => `${weeks(y).length} weeks`)
  const bench = (y: number) => { const ts = (seasons.find((s) => s.year === y)?.teamSeasons ?? []).filter((t) => t.maxPf != null); return ts.length ? avg(ts.map((t) => (t.maxPf! - t.pf) / (t.games || 1))) : NaN }
  yearly('Parity', 'bench', 'Most Points Left on the Bench', 'Average points per team per game below the best possible lineup.', bench, pts, gamesCtx)
  const champ = (y: number) => { const s = seasons.find((x) => x.year === y); return s?.teamSeasons.find((t) => t.memberId === s.champion) }
  const done = (y: number) => !!seasons.find((s) => s.year === y)?.champion
  yearly('Parity', 'cinderella', 'Cinderella Season', 'Lowest regular-season finish by the eventual champion.', (y) => (done(y) ? champ(y)!.regRank : NaN), (v) => `#${v} seed`, (y) => lg.memberById[champ(y)!.memberId]?.name ?? '')
  yearly('Parity', 'dominant', 'Most Dominant Champion', "Champion's regular-season win share.", (y) => { if (!done(y)) return NaN; const t = champ(y)!; return (t.wins + t.ties / 2) / (t.wins + t.losses + t.ties || 1) }, (v) => `${fmt(v * 100, 0)}%`, (y) => { const t = champ(y)!; return `${lg.memberById[t.memberId]?.name ?? ''} · ${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ''}` })

  return defs
}
