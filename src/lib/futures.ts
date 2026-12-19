// Futures: title odds for the next two seasons.
//
// Each team gets a projected strength in points per game above an average team, from three parts:
//   Skill   – franchise Elo, as a z-score. Rosters turn over (only two keepers), so it carries
//             about 30% into next season and 20% into the one after: the smaller part.
//   Keepers – the best legal pair of keepers under the league rules (no rounds 1–3 unless it is a
//             third-year keep, three-year cap, cost halves each year kept, waiver adds cost a 10th,
//             a keeper needs a pick in his round), valued as his per-game scoring over replacement
//             at his position minus what that round's picks usually return. Two years out only
//             keepers who can be kept again count, at half weight.
//   Picks   – draft-pick equity: what the rounds a team owns usually return, against the league
//             average. Two years out it counts that year's picks plus a share of next year's, since
//             next year's draft supplies the keepers.
// Then the seasons are simulated: true strength gets random noise (more two years out), each week
// is played with a median game, the top six make a bracket with two byes.
import type { League } from './stats'
import { franchiseElo } from './elo'
import { playersOf } from './players'
import { playoffOdds } from './odds'

const WEEKS = 14
const GAME_SD = 24
const REPL_RANK: Record<string, number> = { QB: 11, RB: 25, WR: 30, TE: 11, K: 11, DEF: 11 }

export interface KeeperPick { playerId: string; cost: number; year: number; value: number; surplus: number }
export interface FutureTeam {
  memberId: string
  elo: number
  keepers: KeeperPick[] // chosen pair for next season
  keepersLater: KeeperPick[] // who could still be kept the season after
  picks: Record<number, number[]> // season -> rounds owned
  parts: Record<number, { skill: number; keepers: number; picks: number; total: number }> // season -> ppg parts
  title: Record<number, number> // season -> probability
}
export interface RaceTeam { memberId: string; titles: number; p: number }
export interface TitleRace { target: number; teams: RaceTeam[]; medianYear: number | null }
export interface Futures { base: number; years: number[]; teams: FutureTeam[]; races: TitleRace[] }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export function futures(lg: League, sims = 20000): Futures | null {
  // The board moves on once a draft is done: after the 2027 draft it shows 2028 and 2029.
  const raw = [...lg.raw.seasons].reverse().find((s) => (s.draft?.picks?.length ?? 0) > 0)
  const cur = lg.seasons.find((s) => s.year === Number(raw?.league.season))
  if (!cur || !raw) return null
  const base = cur.year
  const years = [base + 1, base + 2]
  const pm = playersOf(lg)
  const ids = cur.teamSeasons.map((t) => t.memberId)
  const rosterOf = Object.fromEntries(cur.teamSeasons.map((t) => [t.rosterId, t.memberId]))
  const elo = franchiseElo(lg).current

  // ---- Per-game value over replacement, by season ----
  const rate: Record<string, number> = {} // `${pid}|${season}` -> points per active game over replacement
  for (const s of lg.seasons) {
    const per: Record<string, number[]> = {}
    for (const w of pm.weeks) if (w.season === s.year && w.pts !== 0) (per[w.playerId] ??= []).push(w.pts)
    const byPos: Record<string, { id: string; ppg: number }[]> = {}
    for (const [id, pts] of Object.entries(per)) {
      if (pts.length < 4) continue
      ;(byPos[pm.info[id]?.pos ?? '?'] ??= []).push({ id, ppg: mean(pts) })
    }
    for (const [pos, list] of Object.entries(byPos)) {
      list.sort((a, b) => b.ppg - a.ppg)
      const repl = list[Math.min(list.length - 1, (REPL_RANK[pos] ?? 11) - 1)]?.ppg ?? 0
      for (const x of list) rate[`${x.id}|${s.year}`] = x.ppg - repl
    }
  }
  // Right after a draft the new season has no games yet: fall back to last season's rate.
  const seasonValue = (pid: string, y: number) => (rate[`${pid}|${y}`] ?? (y === base ? rate[`${pid}|${y - 1}`] : undefined) ?? 0) * WEEKS
  // What a non-keeper pick in each round usually returns (completed seasons).
  const doneYears = new Set(lg.seasons.filter((s) => s.complete).map((s) => s.year))
  const byRound: Record<number, number[]> = {}
  for (const p of pm.picks) if (!p.keeper && doneYears.has(p.season)) (byRound[p.round] ??= []).push(Math.max(0, seasonValue(p.playerId, p.season)))
  const rounds = Number(raw.draft?.rounds ?? 16) || 16
  const roundValue = Array.from({ length: rounds + 1 }, (_, r) => mean(byRound[r] ?? []))
  for (let r = rounds; r >= 1; r--) if (!byRound[r]?.length) roundValue[r] = roundValue[r + 1] ?? 0

  // ---- Pick ownership for the next two drafts ----
  const own: Record<string, number> = {}
  const tx = lg.raw.seasons.flatMap((s) => s.transactions ?? []).filter((t) => t.status === 'complete' && t.draft_picks?.length).sort((a, b) => a.created - b.created)
  for (const t of tx) for (const p of t.draft_picks ?? []) own[`${p.season}|${p.roster_id}|${p.round}`] = p.owner_id
  const picksOf = (rid: number, y: number) => {
    const out: number[] = []
    for (const o of raw.rosters) for (let r = 1; r <= rounds; r++) if ((own[`${y}|${o.roster_id}|${r}`] ?? o.roster_id) === rid) out.push(r)
    return out.sort((a, b) => a - b)
  }
  const equity = (rs: number[]) => rs.reduce((a, r) => a + (roundValue[r] ?? 0), 0)

  // ---- Keepers ----
  const kept = (pid: string, y: number) => pm.picks.some((p) => p.playerId === pid && p.season === y && p.keeper)
  const pickIn = (pid: string, y: number) => pm.picks.find((p) => p.playerId === pid && p.season === y)
  const options = (rid: number, owned: number[]) => {
    const out: KeeperPick[] = []
    for (const pid of raw.rosters.find((r) => r.roster_id === rid)?.players ?? []) {
      const p = pickIn(pid, base)
      const yrs = kept(pid, base) ? (kept(pid, base - 1) ? (kept(pid, base - 2) ? 3 : 2) : 1) : 0
      if (yrs >= 3) continue
      if (p && !p.keeper && p.round <= 3) continue // drafted in rounds 1–3
      let cost = p ? (yrs ? Math.floor(p.round / 2) : p.round) : 10
      cost = Math.max(cost, yrs + 1 === 3 ? 2 : 4)
      // A keeper needs a pick in his round; without one he moves up to the nearest earlier round held.
      const held = owned.filter((r) => r <= cost && r >= (yrs + 1 === 3 ? 2 : 4))
      if (!held.length) continue
      cost = held[held.length - 1]
      const value = seasonValue(pid, base)
      out.push({ playerId: pid, cost, year: yrs + 1, value, surplus: value - (roundValue[cost] ?? 0) })
    }
    return out.sort((a, b) => b.surplus - a.surplus)
  }
  const bestPair = (opts: KeeperPick[], owned: number[]) => {
    let best: KeeperPick[] = [], bv = 0
    const top = opts.filter((o) => o.surplus > 0).slice(0, 8)
    for (let i = 0; i < top.length; i++) {
      if (top[i].surplus > bv) { bv = top[i].surplus; best = [top[i]] }
      for (let j = i + 1; j < top.length; j++) {
        if (top[i].cost === top[j].cost && owned.filter((r) => r === top[i].cost).length < 2) continue
        const v = top[i].surplus + top[j].surplus
        if (v > bv) { bv = v; best = [top[i], top[j]] }
      }
    }
    return best
  }

  const eloVals = ids.map((id) => elo[id] ?? 2000)
  const eMean = mean(eloVals), eSd = Math.sqrt(mean(eloVals.map((v) => (v - eMean) ** 2))) || 1
  const rows = ids.map((id) => {
    const rid = Number(Object.keys(rosterOf).find((k) => rosterOf[Number(k)] === id))
    const p1 = picksOf(rid, years[0]), p2 = picksOf(rid, years[1])
    const keepers = bestPair(options(rid, p1), p1)
    const keepersLater = keepers.filter((k) => k.year < 3).map((k) => {
      const cost = Math.max(Math.floor(k.cost / 2), k.year + 1 === 3 ? 2 : 4)
      return { ...k, cost, year: k.year + 1, surplus: k.value - (roundValue[cost] ?? 0) }
    }).filter((k) => k.surplus > 0)
    return { id, rid, p1, p2, keepers, keepersLater, eq1: equity(p1), eq2: equity(p2) }
  })
  const eq1Mean = mean(rows.map((r) => r.eq1)), eq2Mean = mean(rows.map((r) => r.eq2))

  const teams: FutureTeam[] = rows.map((r, i) => {
    const z = (eloVals[i] - eMean) / eSd
    const k1 = r.keepers.reduce((a, k) => a + k.surplus, 0), k2 = r.keepersLater.reduce((a, k) => a + k.surplus, 0)
    // Keepers and picks are the same currency (a keeper is a pick that returns more than its round),
    // so both count in full; Elo is the smaller, manager-skill part.
    const parts1 = { skill: z * 6 * 0.3, keepers: k1 / WEEKS, picks: (r.eq1 - eq1Mean) / WEEKS }
    const parts2 = { skill: z * 6 * 0.2, keepers: (0.75 * k2) / WEEKS, picks: (r.eq2 - eq2Mean + 0.5 * (r.eq1 - eq1Mean)) / WEEKS }
    return {
      memberId: r.id, elo: eloVals[i], keepers: r.keepers, keepersLater: r.keepersLater,
      picks: { [years[0]]: r.p1, [years[1]]: r.p2 },
      parts: { [years[0]]: { ...parts1, total: 0 }, [years[1]]: { ...parts2, total: 0 } },
      title: {},
    }
  })
  // Keeper value is relative to the league: centre it so the parts sum to an average of zero.
  for (const y of years) {
    const km = mean(teams.map((t) => t.parts[y].keepers))
    for (const t of teams) { t.parts[y].keepers -= km; t.parts[y].total = t.parts[y].skill + t.parts[y].keepers + t.parts[y].picks }
  }
  years.forEach((y, k) => {
    const wins = simulateTitles(teams.map((t) => t.parts[y].total), cur.playoffTeams, sims, k === 0 ? 7 : 8.5, y)
    teams.forEach((t, i) => (t.title[y] = wins[i]))
  })
  return { base, years, teams, races: titleRaces(lg, teams, years, cur.playoffTeams, sims) }
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function simulateTitles(strength: number[], playoffTeams: number, sims: number, talentSd: number, seed: number) {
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
