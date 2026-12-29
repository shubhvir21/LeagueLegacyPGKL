import { describe, expect, it } from 'vitest'
import { finishBonus, franchiseElo } from './elo'
import { buildLeague } from './stats'
import type { BracketMatch, RawData, RawSeason, SleeperMatchup } from './sleeper'

const teams = Array.from({ length: 10 }, (_, i) => i + 1)
const avg = (places: number[]) => places.reduce((a, p) => a + finishBonus(p, 10), 0) / places.length

function matchups(weekPts: Record<number, number>[], playoffPairs: Record<number, [number, number][]> = {}): SleeperMatchup[][] {
  return weekPts.map((pts, wi) => {
    const week = wi + 1
    const pairs = playoffPairs[week]
    const matchupOf = new Map<number, number>()
    if (pairs) pairs.forEach(([a, b], i) => { matchupOf.set(a, i + 1); matchupOf.set(b, i + 1) })
    return teams.map((rid) => ({
      roster_id: rid,
      matchup_id: pairs ? (matchupOf.get(rid) ?? null) : Math.ceil(rid / 2),
      points: pts[rid] ?? 100 + rid + wi,
      starters: [],
      starters_points: [],
    }))
  })
}

function season(opts: {
  lastScored: number
  winners: BracketMatch[]
  losers: BracketMatch[]
  weeks: Record<number, number>[]
}): RawSeason {
  return {
    league: {
      league_id: 'lg', previous_league_id: null, season: '2026', status: 'post_season', name: 'PGKL',
      total_rosters: 10, roster_positions: [], settings: { playoff_week_start: 15, playoff_teams: 6, league_average_match: 0 },
    },
    users: teams.map((rid) => ({ user_id: `u${rid}`, display_name: `t${rid}`, avatar: null })),
    rosters: teams.map((rid) => ({ roster_id: rid, owner_id: `u${rid}`, settings: {} })),
    matchups: matchups(opts.weeks, {
      15: [[10, 6], [3, 1], [8, 9], [2, 7]],
      16: [[5, 3], [4, 10], [1, 6], [8, 2], [9, 7]],
    }),
    winnersBracket: opts.winners,
    losersBracket: opts.losers,
    lastScored: opts.lastScored,
    draft: null,
    transactions: [],
  }
}

function league(raw: RawSeason) {
  const data: RawData = { syncedAt: '2026-12-29T00:00:00Z', nflState: { season: '2026', week: 16, season_type: 'post' }, seasons: [raw], players: {} }
  return buildLeague(data)
}

const rating = (lg: ReturnType<typeof buildLeague>, id: string, week: number) =>
  franchiseElo(lg).history[id].find((p) => p.season === 2026 && p.week === week)!.rating

const winnersOpen: BracketMatch[] = [
  { m: 1, r: 1, t1: 10, t2: 6, w: 10, l: 6 },
  { m: 2, r: 1, t1: 3, t2: 1, w: 3, l: 1 },
  { m: 3, r: 2, t1: 5, t2: 3, w: null, l: null },
  { m: 4, r: 2, t1: 4, t2: 10, w: null, l: null },
  { m: 5, r: 2, p: 5, t1: 1, t2: 6, w: null, l: null },
  { m: 6, r: 3, p: 1, t1: null, t2: null, w: null, l: null, t1_from: { w: 3 }, t2_from: { w: 4 } },
  { m: 7, r: 3, p: 3, t1: null, t2: null, w: null, l: null, t1_from: { l: 3 }, t2_from: { l: 4 } },
]
const losersOpen: BracketMatch[] = [
  { m: 1, r: 1, t1: 8, t2: 9, w: 8, l: 9 },
  { m: 2, r: 1, t1: 2, t2: 7, w: 2, l: 7 },
  { m: 3, r: 2, p: 1, t1: 8, t2: 2, w: null, l: null, t1_from: { w: 1 }, t2_from: { w: 2 } },
  { m: 4, r: 2, p: 3, t1: 9, t2: 7, w: null, l: null, t1_from: { l: 1 }, t2_from: { l: 2 } },
]

describe('playoff finish Elo', () => {
  it('moves semifinal winners toward the final when Sleeper leaves the bracket winner blank', () => {
    const weeks = Array.from({ length: 16 }, () => ({} as Record<number, number>))
    // Week 15: first-round winners, byes already seated in the semis.
    weeks[14] = { 1: 90, 2: 80, 3: 120, 4: 70, 5: 75, 6: 100, 7: 85, 8: 60, 9: 95, 10: 130 }
    // Week 16: eish (5) and Ferda (10) win the semis; toilet bowl lower scores advance.
    weeks[15] = { 1: 93, 2: 126, 3: 124, 4: 93, 5: 136, 6: 139, 7: 134, 8: 109, 9: 117, 10: 131 }
    const lg = league(season({ lastScored: 16, winners: winnersOpen, losers: losersOpen, weeks }))

    const before = Object.fromEntries(teams.map((rid) => [`u${rid}`, rating(lg, `u${rid}`, 15)]))
    const after = Object.fromEntries(teams.map((rid) => [`u${rid}`, rating(lg, `u${rid}`, 16)]))
    const games = franchiseElo(lg).games.filter((g) => g.week === 16)
    const margin = (id: string) => {
      const g = games.find((x) => x.winner === id || x.loser === id)!
      return g.winner === id ? g.pts : -g.pts
    }

    // Semifinal winners hold the 1st/2nd average; losers hold 3rd/4th.
    const moved = (id: string, places: number[]) => after[id] - before[id] - margin(id) - (avg(places) - avg([1, 2, 3, 4]))
    expect(Math.abs(moved('u10', [1, 2]))).toBeLessThanOrEqual(1)
    expect(Math.abs(moved('u5', [1, 2]))).toBeLessThanOrEqual(1)
    expect(Math.abs(moved('u4', [3, 4]))).toBeLessThanOrEqual(1)
    expect(Math.abs(moved('u3', [3, 4]))).toBeLessThanOrEqual(1)
    expect(after.u10).toBeGreaterThan(before.u10)

    // Toilet bowl placement games lock the same way: lower score in the final finishes last.
    const tbMoved = (id: string, from: number[], to: number[]) => after[id] - before[id] - margin(id) - (avg(to) - avg(from))
    expect(Math.abs(tbMoved('u8', [9, 10], [10]))).toBeLessThanOrEqual(1)
    expect(Math.abs(tbMoved('u2', [9, 10], [9]))).toBeLessThanOrEqual(1)
    expect(Math.abs(tbMoved('u9', [7, 8], [8]))).toBeLessThanOrEqual(1)
    expect(Math.abs(tbMoved('u7', [7, 8], [7]))).toBeLessThanOrEqual(1)
    expect(after.u8).toBeLessThan(before.u8)

    const filled = league(season({
      lastScored: 16, weeks,
      winners: winnersOpen.map((m) => m.r !== 2 ? m : m.m === 3 ? { ...m, w: 5, l: 3 } : m.m === 4 ? { ...m, w: 10, l: 4 } : { ...m, w: 6, l: 1 }),
      losers: losersOpen.map((m) => m.r !== 2 ? m : m.m === 3 ? { ...m, w: 8, l: 2 } : { ...m, w: 9, l: 7 }),
    }))
    for (const rid of teams) expect(rating(lg, `u${rid}`, 16)).toBe(rating(filled, `u${rid}`, 16))
  })

  it('sends toilet-bowl results by score when the losers bracket winner is blank', () => {
    const weeks = Array.from({ length: 15 }, () => ({} as Record<number, number>))
    // Lower scores advance in the toilet bowl: 8 and 2 continue, 9 and 7 drop to 7th/8th.
    weeks[14] = { 1: 90, 2: 70, 3: 120, 4: 70, 5: 75, 6: 100, 7: 110, 8: 60, 9: 95, 10: 130 }
    const losersBlank: BracketMatch[] = [
      { m: 1, r: 1, t1: 8, t2: 9, w: null, l: null },
      { m: 2, r: 1, t1: 2, t2: 7, w: null, l: null },
      { m: 3, r: 2, p: 1, t1: null, t2: null, w: null, l: null, t1_from: { w: 1 }, t2_from: { w: 2 } },
      { m: 4, r: 2, p: 3, t1: null, t2: null, w: null, l: null, t1_from: { l: 1 }, t2_from: { l: 2 } },
    ]
    const winnersDone: BracketMatch[] = [
      { m: 1, r: 1, t1: 10, t2: 6, w: 10, l: 6 },
      { m: 2, r: 1, t1: 3, t2: 1, w: 3, l: 1 },
      { m: 3, r: 2, t1: 5, t2: 3, w: null, l: null },
      { m: 4, r: 2, t1: 4, t2: 10, w: null, l: null },
      { m: 5, r: 2, p: 5, t1: 1, t2: 6, w: null, l: null },
      { m: 6, r: 3, p: 1, t1: null, t2: null, w: null, l: null, t1_from: { w: 3 }, t2_from: { w: 4 } },
      { m: 7, r: 3, p: 3, t1: null, t2: null, w: null, l: null, t1_from: { l: 3 }, t2_from: { l: 4 } },
    ]
    const blank = league(season({ lastScored: 15, winners: winnersDone, losers: losersBlank, weeks }))
    const filled = league(season({
      lastScored: 15, winners: winnersDone, weeks,
      losers: [
        { m: 1, r: 1, t1: 8, t2: 9, w: 8, l: 9 },
        { m: 2, r: 1, t1: 2, t2: 7, w: 2, l: 7 },
        { m: 3, r: 2, p: 1, t1: 8, t2: 2, w: null, l: null, t1_from: { w: 1 }, t2_from: { w: 2 } },
        { m: 4, r: 2, p: 3, t1: 9, t2: 7, w: null, l: null, t1_from: { l: 1 }, t2_from: { l: 2 } },
      ],
    }))

    for (const id of ['u2', 'u7', 'u8', 'u9']) {
      expect(rating(blank, id, 15)).toBe(rating(filled, id, 15))
    }
    // Lower first-round scores stay on the 9th/10th path; higher scores move to 7th/8th.
    const reg = (id: string) => rating(filled, id, 14)
    const playoffMargin = (id: string) => {
      const g = franchiseElo(filled).games.find((x) => x.week === 15 && (x.winner === id || x.loser === id))!
      return g.winner === id ? g.pts : -g.pts
    }
    expect(Math.abs(rating(filled, 'u8', 15) - reg('u8') - playoffMargin('u8') - avg([9, 10]))).toBeLessThanOrEqual(1)
    expect(Math.abs(rating(filled, 'u9', 15) - reg('u9') - playoffMargin('u9') - avg([7, 8]))).toBeLessThanOrEqual(1)
  })

  it('still places a finished season when the championship and toilet-bowl winners are blank', () => {
    const weeks = Array.from({ length: 17 }, () => ({} as Record<number, number>))
    weeks[14] = { 1: 90, 2: 70, 3: 120, 4: 70, 5: 75, 6: 100, 7: 110, 8: 60, 9: 95, 10: 130 }
    weeks[15] = { 1: 93, 2: 126, 3: 124, 4: 93, 5: 136, 6: 139, 7: 134, 8: 109, 9: 117, 10: 131 }
    weeks[16] = { 5: 150, 10: 140, 3: 120, 4: 110, 1: 80, 2: 80, 6: 80, 7: 80, 8: 80, 9: 80 }
    const raw = season({
      lastScored: 17, weeks,
      winners: [
        { m: 1, r: 1, t1: 10, t2: 6, w: 10, l: 6 },
        { m: 2, r: 1, t1: 3, t2: 1, w: 3, l: 1 },
        { m: 3, r: 2, t1: 5, t2: 3, w: 5, l: 3 },
        { m: 4, r: 2, t1: 4, t2: 10, w: 10, l: 4 },
        { m: 5, r: 2, p: 5, t1: 1, t2: 6, w: 6, l: 1 },
        { m: 6, r: 3, p: 1, t1: 5, t2: 10, w: null, l: null, t1_from: { w: 3 }, t2_from: { w: 4 } },
        { m: 7, r: 3, p: 3, t1: 3, t2: 4, w: null, l: null, t1_from: { l: 3 }, t2_from: { l: 4 } },
      ],
      losers: [
        { m: 1, r: 1, t1: 8, t2: 9, w: 8, l: 9 },
        { m: 2, r: 1, t1: 2, t2: 7, w: 2, l: 7 },
        { m: 3, r: 2, p: 1, t1: 8, t2: 2, w: null, l: null, t1_from: { w: 1 }, t2_from: { w: 2 } },
        { m: 4, r: 2, p: 3, t1: 9, t2: 7, w: null, l: null, t1_from: { l: 1 }, t2_from: { l: 2 } },
      ],
    })
    raw.league.status = 'complete'
    raw.matchups[16] = raw.matchups[16].map((m) => ({ ...m, matchup_id: m.roster_id === 5 || m.roster_id === 10 ? 1 : m.roster_id === 3 || m.roster_id === 4 ? 2 : null }))
    const lg = league(raw)
    const rank = Object.fromEntries(lg.seasons[0].teamSeasons.map((t) => [t.memberId, t.finalRank]))
    expect(rank).toMatchObject({ u5: 1, u10: 2, u3: 3, u4: 4, u6: 5, u1: 6, u7: 7, u9: 8, u2: 9, u8: 10 })
    expect(lg.seasons[0].toiletBowlLoser).toBe('u8')
    expect(franchiseElo(lg).finishes.find((f) => f.memberId === 'u5')?.place).toBe(1)
    expect(franchiseElo(lg).finishes.find((f) => f.memberId === 'u8')?.place).toBe(10)
  })
})
