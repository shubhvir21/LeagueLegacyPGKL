// Franchise Elo: a long-term, points-based rating that carries across seasons.
//
// Games: every regular-season game moves points from the loser to the winner. Who you beat doesn't
// matter (no upset bonus); how much you won by does: 12 → 35, scaling linearly up to a 60-point
// margin. Median games: scored like a game against the weekly median, 12–35 by distance from it
// (gains and losses scaled to the same total so each week stays zero-sum).
//
// Finish: final placement pays out on a mirrored, zero-sum scale:
//   1st +400 / 10th −400 · 2nd +250 / 9th −250 · 3rd +150 / 8th −150 · 4th +100 / 7th −100 · 5th +50 / 6th −50
// Playoff games pay only the margin part of a game (0–23, the 12–35 scale minus its 12-point base,
// since the finish already rewards the win); the finish itself is paid out as the bracket resolves.
// After each playoff week a team holds the average payout of the places it can still finish in,
// so by the last week everyone holds exactly their finish bonus.
//
// Regular-season bonus, paid after the last regular-season week: all-play record (your record
// had you played every team every week) pays +100 / +75 / +50 / +25 / 0 / 0 / −25 / −50 / −75 / −100 by rank.
//
// Everyone starts at 2000. Before each new season ratings regress 10% toward 2000. Ratings are
// kept within 0–5000.
//
// Takeovers: a franchise that gets a new manager resets to 2000. Nothing is redistributed, so the
// league average can drift away from 2000 after a takeover.
import type { League, Season } from './stats'
import type { BracketMatch, RawSeason } from './sleeper'
import { managerOf } from './tenure'

export const ELO = { start: 2000, min: 0, max: 5000, regress: 0.1, marginCap: 60, game: [12, 35] }
export const TIERS = [
  { name: 'Dynasty', min: 3000 },
  { name: 'Contender', min: 2000 },
  { name: 'Average', min: 1000 },
  { name: 'Rebuilding', min: 0 },
]
export const tierOf = (r: number) => TIERS.find((t) => r >= t.min)!.name

export interface EloPoint { season: number; week: number; rating: number }
export interface EloGame { season: number; week: number; winner: string; loser: string; margin: number; pts: number; playoff: boolean }
export interface EloTakeover { season: number; memberId: string; before: number; after: number }
export interface EloFinish { season: number; memberId: string; place: number; pts: number }
export interface EloResult {
  current: Record<string, number>
  history: Record<string, EloPoint[]>
  games: EloGame[]
  finishes: EloFinish[]
  takeovers: EloTakeover[]
  peak: Record<string, EloPoint>
  low: Record<string, EloPoint>
}

const clamp = (r: number) => Math.max(ELO.min, Math.min(ELO.max, r))
const gameValue = (margin: number) => ELO.game[0] + (ELO.game[1] - ELO.game[0]) * Math.min(1, Math.abs(margin) / ELO.marginCap)
/** Season-ending payout by finish: the top half earns, the mirror place in the bottom half loses the same. */
export const FINISH = [400, 250, 150, 100, 50]
export const finishBonus = (place: number, teams: number) => (place <= teams / 2 ? FINISH[place - 1] ?? 0 : -(FINISH[teams - place] ?? 0))

/** All-play bonus by rank: the top four earn, the mirror places in the bottom four lose the same. */
export const REG_BONUS = [100, 75, 50, 25]
export const regBonus = (rank: number, teams: number) => (rank <= teams / 2 ? REG_BONUS[rank - 1] ?? 0 : -(REG_BONUS[teams - rank] ?? 0))

/** Final placement 1..N for a finished season (winners bracket, toilet bowl, then regular-season order). */
export function placements(_lg: League, s: Season): Record<string, number> {
  return Object.fromEntries(s.teamSeasons.filter((t) => t.finalRank != null).map((t) => [t.memberId, t.finalRank!]))
}

/** Places a match's winner (side 'w') or loser ('l') can still finish in, from the bracket structure. */
function reach(br: BracketMatch[], losers: boolean, teams: number, m: BracketMatch, side: 'w' | 'l' | null): number[] {
  if (m.p) {
    // Winners bracket p decides p / p+1. Toilet bowl p decides the mirror pair from the bottom:
    // the lower score is the bracket winner, so that team takes the worse of the two places.
    if (!losers) return side === 'w' ? [m.p] : side === 'l' ? [m.p + 1] : [m.p, m.p + 1]
    const better = teams - m.p, worse = teams + 1 - m.p
    return side === 'w' ? [worse] : side === 'l' ? [better] : [better, worse]
  }
  const sides = side ? [side] : (['w', 'l'] as const)
  return [...new Set(sides.flatMap((sd) => {
    const next = br.filter((x) => x.t1_from?.[sd] === m.m || x.t2_from?.[sd] === m.m)
    // Sleeper often omits feeder links on the next winners-bracket round. Follow the team
    // that actually advanced, or the first-round loser into the unlinked 5th-place game.
    if (!next.length && sd === 'w' && m.w != null) next.push(...br.filter((x) => x.r === m.r + 1 && (x.t1 === m.w || x.t2 === m.w)))
    if (!next.length && sd === 'l' && !losers) next.push(...br.filter((x) => x.r === m.r + 1 && x.p && !x.t1_from && !x.t2_from))
    return next.flatMap((x) => reach(br, losers, teams, x, null))
  }))]
}

const scoreOf = (raw: RawSeason, week: number, rid: number) => raw.matchups[week - 1]?.find((x) => x.roster_id === rid)?.points

/** Sleeper can leave a finished playoff week's winners blank. Fill those from the scored matchups.
 *  Winners-bracket and 5th-place games go to the higher score; toilet-bowl games go to the lower score. */
function resolveBracket(raw: RawSeason, s: Season, br: BracketMatch[], losers: boolean): BracketMatch[] {
  const out = br.map((m) => ({ ...m, t1_from: m.t1_from && { ...m.t1_from }, t2_from: m.t2_from && { ...m.t2_from } }))
  const byId = new Map(out.map((m) => [m.m, m]))
  for (const m of [...out].sort((a, b) => a.r - b.r || a.m - b.m)) {
    const fill = (slot: 't1' | 't2', from?: { w?: number; l?: number }) => {
      if (m[slot] != null || !from) return
      const src = from.w != null ? byId.get(from.w) : from.l != null ? byId.get(from.l) : undefined
      const rid = from.w != null ? src?.w : src?.l
      if (rid != null) m[slot] = rid
    }
    fill('t1', m.t1_from)
    fill('t2', m.t2_from)
    if (m.w != null || m.t1 == null || m.t2 == null) continue
    const week = s.playoffStart + m.r - 1
    if (week > raw.lastScored) continue
    const p1 = scoreOf(raw, week, m.t1), p2 = scoreOf(raw, week, m.t2)
    if (p1 == null || p2 == null || p1 === p2) continue
    const t1Won = losers ? p1 < p2 : p1 > p2
    m.w = t1Won ? m.t1 : m.t2
    m.l = t1Won ? m.t2 : m.t1
  }
  return out
}

/** Each bracket team's possible final places once playoff round `round` has been played. */
function possiblePlaces(lg: League, s: Season, round: number, fin: Record<string, number> | null): Record<string, number[]> {
  const raw = lg.raw.seasons.find((x) => Number(x.league.season) === s.year)
  const owner = lg.rosterOwner[s.year] ?? {}
  const out: Record<string, number[]> = {}
  if (!raw) return out
  for (const [src, losers] of [[raw.winnersBracket, false], [raw.losersBracket, true]] as const) {
    const br = resolveBracket(raw, s, src, losers)
    const ids = new Set(br.flatMap((m) => [m.t1, m.t2]).filter((x): x is number => x != null))
    for (const rid of ids) {
      const has = (m: BracketMatch) => m.t1 === rid || m.t2 === rid
      const played = br.filter((m) => m.r <= round && has(m) && m.w != null).sort((a, b) => b.r - a.r)[0]
      const upcoming = br.filter((m) => m.r > round && has(m)).sort((a, b) => a.r - b.r)[0]
      let places: number[] | null = null
      // Placement game already played: the exact place (once the season's final placements exist).
      if (!upcoming && played?.p && fin?.[owner[rid]] != null) places = [fin[owner[rid]]]
      else if (upcoming) places = reach(br, losers, s.teams, upcoming, null)
      else if (played) places = reach(br, losers, s.teams, played, played.w === rid ? 'w' : 'l')
      if (places?.length && owner[rid]) out[owner[rid]] = places
    }
  }
  return out
}

function compute(lg: League): EloResult {
  const r: Record<string, number> = {}
  const history: Record<string, EloPoint[]> = {}
  const games: EloGame[] = []
  const finishes: EloFinish[] = []
  const takeovers: EloTakeover[] = []
  for (const s of [...lg.seasons].sort((a, b) => a.year - b.year)) {
    const ended = { ...r } // ratings at the end of last season
    for (const id of Object.keys(r)) r[id] = ELO.start + (1 - ELO.regress) * (r[id] - ELO.start)
    for (const id of Object.keys(ended)) {
      const prev = managerOf(lg, s.year - 1, id), now = managerOf(lg, s.year, id)
      if (prev == null || now == null || prev === now) continue
      r[id] = ELO.start
      takeovers.push({ season: s.year, memberId: id, before: Math.round(ended[id]), after: ELO.start })
    }
    const ids = s.teamSeasons.map((t) => t.memberId)
    const paid: Record<string, number> = {}
    for (const id of ids) {
      r[id] ??= ELO.start
      ;(history[id] ??= []).push({ season: s.year, week: 0, rating: Math.round(r[id]) })
    }
    const raw = lg.raw.seasons.find((x) => Number(x.league.season) === s.year)
    const median = Number(raw?.league.settings.league_average_match ?? 0) === 1
    const sg = lg.games.filter((g) => g.season === s.year && (g.aPts > 0 || g.bPts > 0))
    const weeks = [...new Set(sg.map((g) => g.week))].sort((a, b) => a - b)
    for (const week of weeks) {
      const wk = sg.filter((g) => g.week === week)
      for (const g of wk) {
        if (g.aPts === g.bPts) continue
        const [winner, loser] = g.aPts > g.bPts ? [g.a, g.b] : [g.b, g.a]
        const margin = Math.abs(g.aPts - g.bPts)
        // Playoff games pay only the margin part (0–23): the finish payout already covers the win.
        const pts = gameValue(margin) - (g.playoff ? ELO.game[0] : 0)
        r[winner] = clamp(r[winner] + pts)
        r[loser] = clamp(r[loser] - pts)
        games.push({ season: s.year, week, winner, loser, margin, pts, playoff: g.playoff })
      }
      // Median game: a game against the weekly median, with the distance from it as the margin.
      if (median && !wk.some((g) => g.playoff)) {
        const pts = ids.map((id) => wk.find((g) => g.a === id)?.aPts ?? wk.find((g) => g.b === id)?.bPts ?? 0)
        const sorted = [...pts].sort((a, b) => b - a)
        const line = (sorted[Math.floor(ids.length / 2) - 1] + sorted[Math.floor(ids.length / 2)]) / 2
        // Scored like a head-to-head game against the median, using distance from it as the margin.
        // Gains and losses are scaled to the same total so the week stays zero-sum.
        const raw = pts.map((p) => gameValue(Math.abs(p - line)) * (p > line ? 1 : -1))
        const up = raw.filter((v) => v > 0).reduce((x, v) => x + v, 0), down = -raw.filter((v) => v < 0).reduce((x, v) => x + v, 0)
        const total = (up + down) / 2
        ids.forEach((id, i) => { r[id] = clamp(r[id] + raw[i] * (raw[i] > 0 ? total / (up || 1) : total / (down || 1))) })
      }
      // End of the regular season: all-play record bonus.
      if (week === s.playoffStart - 1 && weeks.includes(week)) {
        const apPct = (t: (typeof s.teamSeasons)[number]) => (t.apW + t.apT / 2) / (t.apW + t.apL + t.apT || 1)
        const byAp = [...s.teamSeasons].sort((a, b) => apPct(b) - apPct(a) || b.pf - a.pf)
        for (const t of s.teamSeasons) {
          r[t.memberId] = clamp(r[t.memberId] + regBonus(byAp.indexOf(t) + 1, s.teams))
        }
      }
      // Playoff weeks: pay out the finish as the bracket narrows each team's possible places.
      if (wk.some((g) => g.playoff)) {
        const fin = s.complete ? placements(lg, s) : null
        const final = week === weeks.at(-1) ? fin : null
        const possible = possiblePlaces(lg, s, week - s.playoffStart + 1, fin)
        for (const id of ids) {
          const places = final ? [final[id]] : possible[id]
          if (!places?.length) continue
          const target = places.reduce((a, p) => a + finishBonus(p, s.teams), 0) / places.length
          const delta = target - (paid[id] ?? 0)
          paid[id] = target
          r[id] = clamp(r[id] + delta)
          if (final) finishes.push({ season: s.year, memberId: id, place: final[id], pts: target })
        }
      }
      for (const id of ids) history[id].push({ season: s.year, week, rating: Math.round(r[id]) })
    }
  }
  const peak: Record<string, EloPoint> = {}, low: Record<string, EloPoint> = {}
  for (const [id, h] of Object.entries(history)) {
    const pts = h.filter((p) => p.week > 0)
    peak[id] = pts.reduce((a, p) => (p.rating > a.rating ? p : a), pts[0] ?? h[0])
    low[id] = pts.reduce((a, p) => (p.rating < a.rating ? p : a), pts[0] ?? h[0])
  }
  return { current: Object.fromEntries(Object.entries(r).map(([id, v]) => [id, Math.round(v)])), history, games, finishes, takeovers, peak, low }
}

const cache = new WeakMap<League, EloResult>()
export function franchiseElo(lg: League) {
  let v = cache.get(lg)
  if (!v) cache.set(lg, (v = compute(lg)))
  return v
}
