// Futures: title odds for the next two seasons, and races to 3 and 5 titles.
//
// Everything is measured in one currency: season value over replacement (a player's points per
// game above a replacement starter at his position, times 14 weeks).
//
//   Picks   – the league drafts snake-style in reverse order of finish (toilet-bowl loser 1.01,
//             champion 1.10, reversing each round). Each overall pick is worth what that slot has
//             historically returned (a fitted curve over every non-keeper pick in league history).
//             A team's pick equity is the sum over the picks it owns.
//   Keepers – each rostered player is projected for next season (regressed toward his position's
//             average, adjusted for age), costed under the keeper rules, and charged the value of
//             the pick he uses. The pair with the most value over cost is assumed kept.
//   Skill   – franchise Elo at the end of the base season, as a z-score.
// Strength = skill + keepers + picks, each scaled by weights fitted on past seasons (FIT), then
// seasons are simulated: 14 weeks with the median game, a six-team bracket.
import type { League, Season } from './stats'
import { franchiseElo } from './elo'
import { playersOf } from './players'
import { playoffOdds } from './odds'

const WEEKS = 14
const GAME_SD = 24
const REPL_RANK: Record<string, number> = { QB: 11, RB: 25, WR: 30, TE: 11, K: 11, DEF: 11 }

// ---- Player projection (calibrated on every player-season pair in league history) ----
// Next year = position mean + carry × (this year − position mean) + age adjustment.
const CARRY: Record<string, number> = { QB: 0.3, RB: 0.55, WR: 0.55, TE: 0.5, K: 0.2, DEF: 0.2 }
const POS_MEAN: Record<string, number> = { QB: -4, RB: 12, WR: 1, TE: 3, K: 0, DEF: 0 }
const AGE_ADJ: Record<string, [number, number][]> = { // [age up to, adjustment]
  RB: [[23, 20], [25, 5], [27, 0], [29, -10], [31, -25], [99, -45]],
  WR: [[23, 10], [25, 8], [27, 0], [29, -12], [99, -20]],
  TE: [[23, 10], [29, 0], [99, -5]],
  QB: [[34, 0], [99, -10]],
}
export const ageAdj = (pos: string, age: number | null) => (age == null || !AGE_ADJ[pos] ? 0 : AGE_ADJ[pos].find(([m]) => age <= m)![1])
export const project = (pos: string, v: number, age: number | null) => (POS_MEAN[pos] ?? 0) + (CARRY[pos] ?? 0.4) * (v - (POS_MEAN[pos] ?? 0)) + ageAdj(pos, age)

// ---- Weights (fitted on past seasons; see the backtest notes on the page) ----
// Backtest (project 2024–2026 from the season before, 30 team-seasons): keepers were the strongest
// signal, picks next, Elo added nothing on its own; residual spread of true talent ≈ 9 ppg.
// Blending in Sleeper's preseason ADP (as that pick's historical value) cut next-year projection
// error from 42.4 to 41.8 (40.7 vs 41.7 for players drafted in the top 150); half and half was best.
export const MARKET_WEIGHT = 0.5
export const FIT = { skill: 0.5, keepers: 2.0, picks: 1.0, talentSd: [9, 10.5] as [number, number] }

export interface KeeperPick { playerId: string; cost: number; pick: number; year: number; value: number; surplus: number; age: number | null; waiver: boolean; adp?: number }
export interface FutureTeam {
  memberId: string
  elo: number
  keepers: KeeperPick[]
  keepersLater: KeeperPick[]
  picks: Record<number, number[]> // season -> rounds owned
  equity: Record<number, number> // season -> pick equity
  slot: Record<number, number> // season -> expected first-round slot (1 = 1.01)
  pickList?: Record<number, PickHeld[]> // season -> every pick held, with its expected spot

  parts: Record<number, { skill: number; keepers: number; picks: number; total: number }> // ppg
  title: Record<number, number>
}
/** A pick a team holds: round, whose pick it originally was, expected spot within the round, value. */
export interface PickHeld { round: number; from: string; spot: number; value: number }
export interface RaceTeam { memberId: string; titles: number; p: number }
export interface TitleRace { target: number; teams: RaceTeam[]; medianYear: number | null }
export interface Futures { base: number; years: number[]; teams: FutureTeam[]; races: TitleRace[]; curve: { A: number; tau: number; C: number }; asOf?: string; marketAsOf?: string | null }
type Raw3 = { skill: number; keepers: number; picks: number }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** Overall pick number in a 10-team snake: odd rounds run 1→10, even rounds 10→1. */
export const overall = (round: number, slot: number, n = 10) => (round - 1) * n + (round % 2 ? slot : n + 1 - slot)

export interface Projection {
  base: number
  years: number[]
  season: Season
  teams: (Omit<FutureTeam, 'parts' | 'title'> & { raw: Record<number, Raw3> })[]
  curve: { A: number; tau: number; C: number }
}

/** Every team's inputs as they stood at the end of `base` (only data through `base` is used). */
export function projectFrom(lg: League, base: number): Projection | null {
  const season = lg.seasons.find((s) => s.year === base)
  const raw = lg.raw.seasons.find((s) => Number(s.league.season) === base)
  if (!season || !raw) return null
  const years = [base + 1, base + 2]
  const year1 = years[0]
  const pm = playersOf(lg)
  const n = season.teamSeasons.length
  const posOf = (id: string) => pm.info[id]?.pos ?? '?'
  const ageIn = (id: string, y: number) => {
    const b = (lg.raw.players[id]?.[3] as string | undefined) || ''
    return b ? y - Number(b.slice(0, 4)) - (Number(b.slice(5, 7)) > 9 ? 1 : 0) : null
  }

  // Season value over replacement, seasons up to base.
  const value: Record<string, number> = {}
  for (const s of lg.seasons) {
    if (s.year > base) continue
    const per: Record<string, number[]> = {}
    for (const w of pm.weeks) if (w.season === s.year && w.pts !== 0) (per[w.playerId] ??= []).push(w.pts)
    const byPos: Record<string, { id: string; ppg: number }[]> = {}
    for (const [id, pts] of Object.entries(per)) if (pts.length >= 4) (byPos[posOf(id)] ??= []).push({ id, ppg: mean(pts) })
    for (const [pos, list] of Object.entries(byPos)) {
      list.sort((a, b) => b.ppg - a.ppg)
      const repl = list[Math.min(list.length - 1, (REPL_RANK[pos] ?? 11) - 1)]?.ppg ?? 0
      for (const x of list) value[`${x.id}|${s.year}`] = (x.ppg - repl) * WEEKS
    }
  }
  // Right after a draft the base season has no games yet: use the season before.
  const lastValue = (id: string): number | undefined => value[`${id}|${base}`] ?? value[`${id}|${base - 1}`]

  // Pick curve: value by overall pick, fitted to every non-keeper pick in seasons finished by base.
  const pts: [number, number][] = []
  for (const p of pm.picks) {
    const s = lg.seasons.find((x) => x.year === p.season)
    if (p.keeper || !s?.complete || p.season > base) continue
    pts.push([p.pickNo, Math.max(0, value[`${p.playerId}|${p.season}`] ?? 0)])
  }
  const curve = fitCurve(pts)
  const pickValue = (k: number) => curve.A * Math.exp(-k / curve.tau) + curve.C

  // Draft order: next year's slots come from this year's finish (last place picks first). A live
  // season uses its finish odds.
  const live = !season.complete ? playoffOdds(lg, base) : null
  const slot1: Record<number, number[]> = {} // original roster -> P(slot = k + 1)
  for (const t of season.teamSeasons) {
    const d = new Array(n).fill(0)
    if (t.finalRank) d[n - t.finalRank] = 1
    else {
      const places = live?.teams.find((x) => x.memberId === t.memberId)?.places
      if (places?.length === n) places.forEach((p, k) => (d[n - 1 - k] += p))
      else d.fill(1 / n)
    }
    slot1[t.rosterId] = d
  }
  const expectedPick = (orig: number, round: number, dist: Record<number, number[]>) => dist[orig].reduce((a, p, k) => a + p * pickValue(overall(round, k + 1, n)), 0)

  // Pick ownership for both drafts (trades made through the base season).
  const rounds = Number(raw.draft?.rounds ?? 16) || 16
  const own: Record<string, number> = {}
  const tx = lg.raw.seasons.filter((s) => Number(s.league.season) <= base).flatMap((s) => s.transactions ?? [])
    .filter((t) => t.status === 'complete' && t.draft_picks?.length).sort((a, b) => a.created - b.created)
  for (const t of tx) for (const p of t.draft_picks ?? []) own[`${p.season}|${p.roster_id}|${p.round}`] = p.owner_id
  const owned = (rid: number, y: number) => {
    const out: { orig: number; round: number }[] = []
    for (const t of season.teamSeasons) for (let r = 1; r <= rounds; r++) if ((own[`${y}|${t.rosterId}|${r}`] ?? t.rosterId) === rid) out.push({ orig: t.rosterId, round: r })
    return out
  }

  // Elo at the end of the base season.
  const hist = franchiseElo(lg).history
  const eloAt = (id: string) => [...(hist[id] ?? [])].reverse().find((h) => h.season <= base)?.rating ?? 2000

  // Preseason ADP for next season (Sleeper, PPR), when the sync has it.
  const market = lg.raw.market?.[String(year1)]?.adp ?? {}
  const kept = (pid: string, y: number) => pm.picks.some((p) => p.playerId === pid && p.season === y && p.keeper)
  const pickIn = (pid: string, y: number) => pm.picks.find((p) => p.playerId === pid && p.season === y)
  const txBase = (raw.transactions ?? []).filter((t) => t.status === 'complete').sort((a, b) => b.created - a.created)

  const teams = season.teamSeasons.map((ts) => {
    const id = ts.memberId, rid = ts.rosterId
    const p1 = owned(rid, year1), p2 = owned(rid, years[1])
    const eq1 = p1.reduce((a, p) => a + expectedPick(p.orig, p.round, slot1), 0)

    const opts: KeeperPick[] = []
    for (const pid of raw.rosters.find((r) => r.roster_id === rid)?.players ?? []) {
      const v = lastValue(pid)
      const adp = market[pid]
      if (v == null && adp == null) continue
      const draft = pickIn(pid, base)
      const add = txBase.find((t) => t.adds?.[pid] === rid)
      // Picked up off waivers or free agency after being drafted elsewhere, or dropped and
      // re-added: always costs a 10th (no 10th held: the next earlier round held). A trade keeps his contract.
      const waiver = !!add && add.type !== 'trade'
      const yrs = waiver ? 0 : kept(pid, base) ? (kept(pid, base - 1) ? (kept(pid, base - 2) ? 3 : 2) : 1) : 0
      if (yrs >= 3) continue
      if (!waiver && draft && !draft.keeper && draft.round <= 3) continue
      // A first keep can't be in rounds 1–3; repeat keeps halve each year and bottom out at round 2.
      const floor = yrs === 0 ? 4 : 2
      let cost = waiver ? 10 : draft ? (yrs ? Math.floor(draft.round / 2) : draft.round) : 10
      cost = Math.max(cost, floor)
      // He needs a pick in his round; without one he moves up to the nearest earlier round held.
      let r = cost
      while (r >= floor && !p1.some((p) => p.round === r)) r--
      if (r < floor) continue
      const pick = Math.min(...p1.filter((p) => p.round === r).map((p) => expectedPick(p.orig, p.round, slot1)))
      const age = ageIn(pid, year1)
      // Half our projection, half what the market's ADP says he's worth (that pick's historical value).
      const ours = v == null ? null : project(posOf(pid), v, age)
      const mkt = adp != null && adp <= 200 ? pickValue(adp) : null
      const proj = ours == null ? mkt! : mkt == null ? ours : MARKET_WEIGHT * mkt + (1 - MARKET_WEIGHT) * ours
      if (proj == null) continue
      opts.push({ playerId: pid, cost: r, pick, year: yrs + 1, value: proj, surplus: proj - pick, age, waiver, ...(adp != null ? { adp } : {}) })
    }
    opts.sort((a, b) => b.surplus - a.surplus)
    const keepers = bestPair(opts, p1.map((p) => p.round))
    // Two years out: keepers who can be kept again, projected one more year on.
    const keepersLater = keepers.filter((k) => k.year < 3).map((k) => {
      const age = k.age == null ? null : k.age + 1
      const cost = Math.max(Math.floor(k.cost / 2), 2)
      return { ...k, cost, age, year: k.year + 1, value: project(posOf(k.playerId), k.value, age), pick: 0, surplus: 0 }
    })
    return { id, rid, p1, p2, eq1, keepers, keepersLater }
  })

  // Year-two draft order isn't known: half by projected year-one strength (weakest picks first),
  // half an average slot.
  const e0 = teams.map((t) => eloAt(t.id)), em = mean(e0), es = Math.sqrt(mean(e0.map((v) => (v - em) ** 2))) || 1
  const str1 = new Map(teams.map((t, i) => [t, FIT.skill * (e0[i] - em) / es + (FIT.keepers * t.keepers.reduce((a, k) => a + k.surplus, 0) + FIT.picks * t.eq1) / WEEKS]))
  const eqRank = [...teams].sort((a, b) => str1.get(a)! - str1.get(b)!)
  const slot2: Record<number, number[]> = {}
  for (const t of teams) { const d = new Array(n).fill(0.5 / n); d[eqRank.indexOf(t)] += 0.5; slot2[t.rid] = d }
  const out = teams.map((t) => {
    const eq2 = t.p2.reduce((a, p) => a + expectedPick(p.orig, p.round, slot2), 0)
    const later = t.keepersLater.map((k) => { const pick = expectedPick(t.rid, k.cost, slot2); return { ...k, pick, surplus: k.value - pick } }).filter((k) => k.surplus > 0)
    return { ...t, eq2, keepersLater: later }
  })
  const eloVals = out.map((t) => eloAt(t.id))
  const eMean = mean(eloVals), eSd = Math.sqrt(mean(eloVals.map((v) => (v - eMean) ** 2))) || 1
  const eq1m = mean(out.map((t) => t.eq1)), eq2m = mean(out.map((t) => t.eq2))
  const k1 = out.map((t) => t.keepers.reduce((a, k) => a + k.surplus, 0)), k2 = out.map((t) => t.keepersLater.reduce((a, k) => a + k.surplus, 0))
  const k1m = mean(k1), k2m = mean(k2)
  const expSlot = (d: number[]) => d.reduce((a, p, k) => a + p * (k + 1), 0)
  const memberOfRoster = Object.fromEntries(season.teamSeasons.map((t) => [t.rosterId, t.memberId]))
  // Spot within the round: odd rounds follow the slot, even rounds run backwards (snake).
  const held = (p: { orig: number; round: number }, dist: Record<number, number[]>): PickHeld => {
    const sl = expSlot(dist[p.orig])
    return { round: p.round, from: memberOfRoster[p.orig], spot: p.round % 2 ? sl : n + 1 - sl, value: expectedPick(p.orig, p.round, dist) }
  }
  return {
    base, years, season, curve,
    teams: out.map((t, i) => ({
      memberId: t.id, elo: eloVals[i], keepers: t.keepers, keepersLater: t.keepersLater,
      picks: { [year1]: t.p1.map((p) => p.round).sort((a, b) => a - b), [years[1]]: t.p2.map((p) => p.round).sort((a, b) => a - b) },
      equity: { [year1]: t.eq1, [years[1]]: t.eq2 },
      slot: { [year1]: expSlot(slot1[t.rid]), [years[1]]: expSlot(slot2[t.rid]) },
      pickList: {
        [year1]: t.p1.map((p) => held(p, slot1)).sort((a, b) => a.round - b.round || a.spot - b.spot),
        [years[1]]: t.p2.map((p) => held(p, slot2)).sort((a, b) => a.round - b.round || a.spot - b.spot),
      },
      raw: {
        [year1]: { skill: (eloVals[i] - eMean) / eSd, keepers: k1[i] - k1m, picks: t.eq1 - eq1m },
        [years[1]]: { skill: (eloVals[i] - eMean) / eSd, keepers: k2[i] - k2m, picks: t.eq2 - eq2m + 0.5 * (t.eq1 - eq1m) },
      },
    })),
  }
}

/** Inputs to points per game vs an average team. Year two fades skill and keepers. */
export const toPpg = (r: Raw3, k: number) => {
  const fade = k === 0 ? 1 : 0.7
  const skill = FIT.skill * r.skill * fade, keepers = (FIT.keepers * r.keepers * fade) / WEEKS, picks = (FIT.picks * r.picks) / WEEKS
  return { skill, keepers, picks, total: skill + keepers + picks }
}

export function futures(lg: League, sims = 20000): Futures | null {
  // The board moves on once a draft is done: after the 2027 draft it shows 2028 and 2029.
  const raw = [...lg.raw.seasons].reverse().find((s) => (s.draft?.picks?.length ?? 0) > 0)
  const pr = raw ? projectFrom(lg, Number(raw.league.season)) : null
  if (!pr) return null
  const teams: FutureTeam[] = pr.teams.map((t) => ({ ...t, parts: Object.fromEntries(pr.years.map((y, k) => [y, toPpg(t.raw[y], k)])), title: {} }))
  pr.years.forEach((y, k) => {
    const wins = simulateTitles(teams.map((t) => t.parts[y].total), pr.season.playoffTeams, sims, FIT.talentSd[k], y)
    teams.forEach((t, i) => (t.title[y] = wins[i]))
  })
  return { base: pr.base, years: pr.years, teams, curve: pr.curve, races: titleRaces(lg, teams, pr.years, pr.season.playoffTeams, sims), marketAsOf: lg.raw.market?.[String(pr.years[0])]?.asOf ?? null }
}

/** Every published set of lines, oldest first (all boards, so earlier seasons' lines stay browsable).
 *  Before anything is published, a live run stands in. */
export function publishedFutures(lg: League): Futures[] {
  const snaps = (lg.raw.futures ?? []).map((s) => ({ ...(s.data as Futures), asOf: s.asOf }))
  if (snaps.length) return snaps
  const f = futures(lg)
  return f ? [f] : []
}

/** Lines refresh on the 1st and 15th of each month (UTC). */
export function lastRefresh(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() >= 15 ? 15 : 1))
}
export function nextRefresh(now: Date): Date {
  return now.getUTCDate() < 15 ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15)) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
}
/** Called by the sync: add a snapshot if due. Returns true when one was added. */
export function snapshotFutures(lg: League, nowIso: string): boolean {
  const raw = [...lg.raw.seasons].reverse().find((s) => (s.draft?.picks?.length ?? 0) > 0)
  const base = Number(raw?.league.season)
  const last = lg.raw.futures?.filter((s) => s.base === base).at(-1)
  if (last && Date.parse(last.asOf) >= lastRefresh(new Date(nowIso)).getTime()) return false
  const f = futures(lg)
  if (!f) return false
  lg.raw.futures = [...(lg.raw.futures ?? []), { asOf: nowIso, base, data: f }]
  return true
}

function fitCurve(pts: [number, number][]) {
  if (pts.length < 20) return { A: 77, tau: 24, C: 6 }
  let best = { sse: Infinity, A: 0, tau: 24, C: 0 }
  for (let tau = 5; tau <= 120; tau++) {
    const xs = pts.map(([k]) => Math.exp(-k / tau)), ys = pts.map(([, v]) => v)
    const mx = mean(xs), my = mean(ys)
    const A = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / (xs.reduce((a, x) => a + (x - mx) ** 2, 0) || 1)
    const C = my - A * mx
    const sse = xs.reduce((a, x, i) => a + (A * x + C - ys[i]) ** 2, 0)
    if (sse < best.sse) best = { sse, A, tau, C }
  }
  return { A: best.A, tau: best.tau, C: best.C }
}

/** Managers keep the pair worth the most over the picks they cost (projected value minus pick value).
 *  Two in one round need two picks there. */
function bestPair(opts: KeeperPick[], rounds: number[]) {
  let best: KeeperPick[] = [], bv = 0
  const top = opts.filter((o) => o.surplus > 0).sort((a, b) => b.surplus - a.surplus).slice(0, 10)
  for (let i = 0; i < top.length; i++) {
    if (top[i].surplus > bv) { bv = top[i].surplus; best = [top[i]] }
    for (let j = i + 1; j < top.length; j++) {
      if (top[i].cost === top[j].cost && rounds.filter((r) => r === top[i].cost).length < 2) continue
      const v = top[i].surplus + top[j].surplus
      if (v > bv) { bv = v; best = [top[i], top[j]] }
    }
  }
  return best
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

export function simulateTitles(strength: number[], playoffTeams: number, sims: number, talentSd: number, seed: number) {
  const n = strength.length, r = rng(seed)
  const gauss = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()) }
  const titles = new Float64Array(n)
  const P = Math.min(playoffTeams, n), byes = P === 6 ? 2 : 0
  const tru = new Float64Array(n), W = new Float64Array(n), PF = new Float64Array(n), wk = new Float64Array(n)
  const idx = Array.from({ length: n }, (_, i) => i)
  for (let s = 0; s < sims; s++) {
    for (let i = 0; i < n; i++) { tru[i] = strength[i] + talentSd * gauss(); W[i] = 0; PF[i] = 0 }
    for (let w = 0; w < WEEKS; w++) {
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]] }
      for (let i = 0; i < n; i++) { wk[i] = tru[i] + GAME_SD * gauss(); PF[i] += wk[i] }
      for (let k = 0; k + 1 < n; k += 2) W[wk[idx[k]] >= wk[idx[k + 1]] ? idx[k] : idx[k + 1]]++
      const sorted = Array.from(wk).sort((a, b) => b - a), line = (sorted[Math.floor(n / 2) - 1] + sorted[Math.floor(n / 2)]) / 2
      for (let i = 0; i < n; i++) if (wk[i] > line) W[i]++
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => W[b] - W[a] || PF[b] - PF[a]).slice(0, P)
    const game = (a: number, b: number) => (tru[a] + GAME_SD * gauss() >= tru[b] + GAME_SD * gauss() ? a : b)
    let alive = order
    if (byes) {
      const rest = alive.slice(byes), adv: number[] = []
      for (let k = 0; k < rest.length / 2; k++) adv.push(game(rest[k], rest[rest.length - 1 - k]))
      alive = [...alive.slice(0, byes), ...adv.sort((a, b) => order.indexOf(a) - order.indexOf(b))]
    }
    while (alive.length > 1) {
      const adv: number[] = []
      for (let k = 0; k < alive.length / 2; k++) adv.push(game(alive[k], alive[alive.length - 1 - k]))
      alive = adv.sort((a, b) => order.indexOf(a) - order.indexOf(b))
    }
    titles[alive[0]]++
  }
  return Array.from(titles, (x) => x / sims)
}

/** American odds, rounded the way a sportsbook would show them. */
export function american(p: number): string {
  if (p <= 0) return 'OFF'
  if (p >= 1) return '—'
  const v = p >= 0.5 ? (100 * p) / (1 - p) : (100 * (1 - p)) / p
  const step = v >= 2000 ? 100 : v >= 1000 ? 50 : v >= 300 ? 10 : 5
  const r = Math.max(100, Math.round(v / step) * step)
  return p >= 0.5 ? `-${r}` : `+${r.toLocaleString()}`
}

/** Race to N titles: championships so far, this season's title odds if it is still going, then
 *  the projected seasons; beyond the two projected years strength fades toward even. Seasons are
 *  drawn independently from each year's title odds. */
function titleRaces(lg: League, teams: FutureTeam[], years: number[], playoffTeams: number, sims: number): TitleRace[] {
  const ids = teams.map((t) => t.memberId)
  const titles = ids.map((id) => lg.seasons.filter((s) => s.complete).filter((s) => s.teamSeasons.some((t) => t.memberId === id && t.finalRank === 1)).length)
  const live = lg.seasons[0] && !lg.seasons[0].complete ? lg.seasons[0] : null
  const liveOdds = live ? playoffOdds(lg, live.year) : null
  const now = live ? ids.map((id) => liveOdds?.teams.find((t) => t.memberId === id)?.title ?? 0) : null
  const startYear = live ? live.year : years[0] - 1
  const HORIZON = 40
  const dist: number[][] = []
  const last = years[years.length - 1]
  for (let k = 0; k < 6; k++) {
    const y = years[0] + k
    if (k < years.length) dist.push(teams.map((t) => t.title[y]))
    else dist.push(simulateTitles(teams.map((t) => t.parts[last].total * 0.7 ** (k - years.length + 1)), playoffTeams, 6000, 9, y))
  }
  const r = rng(77)
  const draw = (p: number[]) => { let u = r(), i = 0; for (; i < p.length - 1; i++) { u -= p[i]; if (u < 0) break } return i }
  return [3, 5].map((target) => {
    const first = new Float64Array(ids.length), when: number[] = []
    for (let s = 0; s < sims; s++) {
      const c = titles.slice()
      let winner = c.findIndex((x) => x >= target), year = startYear
      if (winner < 0 && now && now.some((x) => x > 0)) { const w = draw(now); if (++c[w] >= target) winner = w }
      for (let k = 0; winner < 0 && k < HORIZON; k++) {
        year = years[0] + k
        const w = draw(dist[Math.min(k, dist.length - 1)])
        if (++c[w] >= target) winner = w
      }
      if (winner >= 0) { first[winner]++; when.push(year) }
    }
    when.sort((a, b) => a - b)
    return {
      target,
      teams: ids.map((id, i) => ({ memberId: id, titles: titles[i], p: first[i] / sims })).sort((a, b) => b.p - a.p),
      medianYear: when.length ? when[Math.floor(when.length / 2)] : null,
    }
  })
}
