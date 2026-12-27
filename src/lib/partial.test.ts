import { describe, expect, it } from 'vitest'
import { DEFAULT_MODEL, posSd } from './model'
import { simulate, type Ctx, type PartialWeek } from './odds'
import { buildPartialWeek } from './partial'
import type { StarterLine } from './live'
import type { Season } from './stats'

const game = (status: 'scheduled' | 'live' | 'final', period = 0) => ({ eventId: 'e', away: 'GB', home: 'DET', startsAt: '2026-11-26T18:00:00Z', status, period, awayScore: 0, homeScore: 0 })
const line = (playerId: string, actual: number, projected: number, status: 'scheduled' | 'live' | 'final'): StarterLine =>
  ({ playerId, actual, projected, source: 'live', game: game(status, status === 'live' ? 3 : 0) })
const pos = (id: string) => (id.startsWith('q') ? 'QB' : id.startsWith('r') ? 'RB' : 'WR')
const side = (memberId: string, slots: string[], starters: (StarterLine | null)[], bench: StarterLine[] = [], nflOf: (id: string) => string | null = () => 'GB', replacement: Record<string, number> = {}) => ({ memberId, slots, starters, bench, pos, nflOf, replacement })

describe('buildPartialWeek', () => {
  it('banks a finished game and leaves nothing random', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 21, 21, 'final')])], DEFAULT_MODEL)
    expect(w.week).toBe(12)
    expect(w.teams.a).toEqual({ fixed: 21, starters: [], open: 0 })
  })

  it('keeps an unplayed player fully random, with his projection as the mean', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 0, 14, 'scheduled')])], DEFAULT_MODEL)
    const s = w.teams.a!.starters[0]!
    expect(w.teams.a!.fixed).toBe(0)
    expect(s.m).toBeCloseTo(14, 6)
    expect(s.sd).toBeCloseTo(posSd(DEFAULT_MODEL, 'WR', 14), 6)
  })

  it('banks points so far for a live player and narrows his spread to what is left', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 8, 14, 'live')])], DEFAULT_MODEL)
    const s = w.teams.a!.starters[0]!
    expect(w.teams.a!.fixed).toBe(8)
    expect(s.m).toBeCloseTo(6, 6)
    expect(s.sd).toBeLessThan(posSd(DEFAULT_MODEL, 'WR', 14))
    expect(s.sd).toBeGreaterThan(0)
  })

  it('fills an empty starter slot with the best unplayed bench player who fits it', () => {
    const w = buildPartialWeek(12, [side('a', ['QB', 'WR'], [line('q1', 0, 20, 'scheduled'), null], [line('w9', 0, 9, 'scheduled'), line('r9', 0, 15, 'scheduled')])], DEFAULT_MODEL)
    // the RB cannot fill a WR slot, so the 9-point WR does
    expect(w.teams.a!.starters.map((x) => x.m).sort((x, y) => x - y)).toEqual([9, 20])
  })

  it('starts a better unplayed bench player over a weaker unplayed starter', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 0, 6, 'scheduled')], [line('w2', 0, 13, 'scheduled')])], DEFAULT_MODEL)
    expect(w.teams.a!.starters.map((x) => x.m)).toEqual([13])
  })

  it('fills an empty slot with the waiver-wire level when nobody on the roster fits', () => {
    const w = buildPartialWeek(12, [side('a', ['WR', 'WR'], [line('w1', 0, 14, 'scheduled'), null], [], () => 'GB', { WR: 8 })], DEFAULT_MODEL)
    const picked = w.teams.a!.starters
    expect(picked.map((x) => x.m).sort((x, y) => x - y)).toEqual([8, 14])
    expect(picked.find((x) => x.m === 8)!.nfl).toBe(-1)
  })

  it('fills every empty slot a position can play, not just one', () => {
    const w = buildPartialWeek(12, [side('a', ['WR', 'WR', 'FLEX'], [null, null, null], [], () => 'GB', { WR: 8 })], DEFAULT_MODEL)
    expect(w.teams.a!.starters.map((x) => x.m)).toEqual([8, 8, 8])
  })

  it('prefers a rostered player over the waiver-wire level when he is better', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 0, 14, 'scheduled')], [], () => 'GB', { WR: 8 })], DEFAULT_MODEL)
    expect(w.teams.a!.starters.map((x) => x.m)).toEqual([14])
  })

  it('never swaps out a player whose game has started, even for a better bench player', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 2, 4, 'live')], [line('w2', 0, 13, 'scheduled')])], DEFAULT_MODEL)
    expect(w.teams.a!.fixed).toBe(2)
    expect(w.teams.a!.starters.map((x) => x.m)).toEqual([2])
  })

  it('does not bring in a bench player whose game is over', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 0, 6, 'scheduled')], [line('w2', 20, 20, 'final')])], DEFAULT_MODEL)
    expect(w.teams.a!.fixed).toBe(0)
    expect(w.teams.a!.starters.map((x) => x.m)).toEqual([6])
  })

  it('gives teammates on one NFL team the same correlation index across teams', () => {
    const w = buildPartialWeek(12, [
      side('a', ['WR'], [line('w1', 0, 10, 'scheduled')], [], () => 'GB'),
      side('b', ['WR', 'WR'], [line('w2', 0, 11, 'scheduled'), line('w3', 0, 12, 'scheduled')], [], (id) => (id === 'w2' ? 'GB' : 'DET')),
    ], DEFAULT_MODEL)
    const nflOfProjection = (team: string, m: number) => w.teams[team]!.starters.find((x) => x.m === m)!.nfl
    expect(nflOfProjection('a', 10)).toBe(nflOfProjection('b', 11)) // both GB
    expect(nflOfProjection('b', 12)).not.toBe(nflOfProjection('b', 11)) // DET
  })

  it('treats a player with no team as independent', () => {
    const w = buildPartialWeek(12, [side('a', ['WR'], [line('w1', 0, 10, 'scheduled')], [], () => null)], DEFAULT_MODEL)
    expect(w.teams.a!.starters[0]!.nfl).toBe(-1)
  })
})

describe('simulate with a week in progress', () => {
  const ctx: Ctx = {
    season: { year: 2026, playoffTeams: 1, playoffStart: 4 } as Season,
    ids: ['a', 'b'], scores: { a: [100], b: [100] },
    pairings: { 1: [['a', 'b']], 2: [['a', 'b']], 3: [['a', 'b']] },
    lastReg: 3, median: false, priorMean: 100, priorSd: 20,
  }
  const odds = (partial?: PartialWeek) => Object.fromEntries(simulate(ctx, 1, 3000, 7, { partial }).teams.map((t) => [t.memberId, t]))

  it('treats two equal teams as even without it', () => {
    expect(odds().a!.playoff).toBeGreaterThan(0.4)
    expect(odds().a!.playoff).toBeLessThan(0.6)
  })

  it('lets the team that is far ahead win the week', () => {
    const r = odds({ week: 2, teams: { a: { fixed: 160, starters: [] }, b: { fixed: 60, starters: [] } } })
    expect(r.a!.playoff).toBeGreaterThan(0.7)
    expect(r.b!.playoff).toBeLessThan(0.3)
    expect(r.a!.rating).toBeCloseTo(160, 0)
  })

  it('still draws the players who have not played', () => {
    const swing = { fixed: 100, starters: [{ m: 30, sd: 40, nfl: -1 }] }
    const r = odds({ week: 2, teams: { a: swing, b: { fixed: 130, starters: [] } } })
    expect(r.a!.playoff).toBeGreaterThan(0.3)
    expect(r.a!.playoff).toBeLessThan(0.7)
  })

  it('ignores a week that is not the next one', () => {
    const r = odds({ week: 3, teams: { a: { fixed: 500, starters: [] }, b: { fixed: 0, starters: [] } } })
    expect(r.a!.rating).toBeLessThan(150)
  })
})

describe('simulate with a playoff week in progress', () => {
  const ctx: Ctx = {
    season: { year: 2026, playoffTeams: 2, playoffStart: 2 } as Season,
    ids: ['a', 'b', 'c', 'd'],
    scores: { a: [130], b: [120], c: [90], d: [80] },
    pairings: { 1: [['a', 'd'], ['b', 'c']] },
    lastReg: 1, lastPo: 2, median: false, priorMean: 100, priorSd: 20,
    poLive: { 2: [['a', 'b'], ['c', 'd']] },
  }
  const odds = (partial?: PartialWeek) => Object.fromEntries(simulate(ctx, 1, 2500, 11, { partial }).teams.map((t) => [t.memberId, t]))

  it('lets a team that is far ahead in the final lock up the title', () => {
    const r = odds({ week: 2, teams: { a: { fixed: 180, starters: [] }, b: { fixed: 70, starters: [] }, c: { fixed: 100, starters: [] }, d: { fixed: 90, starters: [] } } })
    expect(r.a!.title).toBeGreaterThan(0.95)
    expect(r.b!.title).toBeLessThan(0.05)
    expect(r.a!.rating).toBeCloseTo(180, 0)
    expect(simulate(ctx, 1, 200, 11, { partial: { week: 2, teams: { a: { fixed: 180, starters: [] }, b: { fixed: 70, starters: [] }, c: { fixed: 100, starters: [] }, d: { fixed: 90, starters: [] } } } }).partial).toBe(true)
  })

  it('uses the live consolation scores for toilet-bowl odds', () => {
    // Lower score advances, so the team stuck on 40 is the one heading for last.
    const r = odds({ week: 2, teams: { a: { fixed: 120, starters: [] }, b: { fixed: 110, starters: [] }, c: { fixed: 40, starters: [] }, d: { fixed: 150, starters: [] } } })
    expect(r.c!.last).toBeGreaterThan(0.95)
    expect(r.d!.last).toBeLessThan(0.05)
  })

  it('still draws playoff starters who have not played', () => {
    const r = odds({ week: 2, teams: { a: { fixed: 90, starters: [{ m: 40, sd: 35, nfl: -1 }] }, b: { fixed: 120, starters: [] }, c: { fixed: 100, starters: [] }, d: { fixed: 90, starters: [] } } })
    expect(r.a!.title).toBeGreaterThan(0.15)
    expect(r.a!.title).toBeLessThan(0.85)
  })

  it('ignores a later playoff week that is not underway', () => {
    const r = odds({ week: 3, teams: { a: { fixed: 500, starters: [] }, b: { fixed: 0, starters: [] }, c: { fixed: 0, starters: [] }, d: { fixed: 0, starters: [] } } })
    expect(r.a!.rating).toBeLessThan(200)
    expect(simulate(ctx, 1, 50, 11, { partial: { week: 3, teams: { a: { fixed: 500, starters: [] } } } }).partial).toBeUndefined()
  })

  it('uses the live playoff pairing instead of reseeding by record', () => {
    const four: Ctx = {
      season: { year: 2026, playoffTeams: 4, playoffStart: 2 } as Season,
      ids: ['a', 'b', 'c', 'd'],
      scores: { a: [130], b: [120], c: [110], d: [100] },
      pairings: { 1: [['a', 'd'], ['b', 'c']] },
      lastReg: 1, lastPo: 3, median: false, priorMean: 100, priorSd: 20,
      poLive: { 2: [['a', 'b'], ['c', 'd']] },
    }
    // Default pairing would be 1 vs 4 and 2 vs 3 (a vs d, b vs c). The live bracket is a vs b and c vs d.
    const live: PartialWeek = { week: 2, teams: { a: { fixed: 100, starters: [] }, b: { fixed: 170, starters: [] }, c: { fixed: 180, starters: [] }, d: { fixed: 90, starters: [] } } }
    const withLive = Object.fromEntries(simulate(four, 1, 2500, 11, { partial: live }).teams.map((t) => [t.memberId, t]))
    const reseeded = Object.fromEntries(simulate({ ...four, poLive: undefined }, 1, 2500, 11, { partial: live }).teams.map((t) => [t.memberId, t]))
    expect(withLive.b!.final).toBeGreaterThan(0.95)
    expect(withLive.a!.final).toBeLessThan(0.05)
    expect(reseeded.a!.final).toBeGreaterThan(0.95)
    expect(reseeded.b!.final).toBeLessThan(0.05)
  })
})

describe('next-week outcomes in a median league', () => {
  // Week 2 is pinned: a 100 vs b 120, c 50 vs d 60; the median line is 80.
  // a loses the matchup but beats the median, b wins both, c loses both, d wins the matchup but misses the median.
  const ctx: Ctx = {
    season: { year: 2026, playoffTeams: 2, playoffStart: 4 } as Season,
    ids: ['a', 'b', 'c', 'd'], scores: { a: [90], b: [90], c: [90], d: [90] },
    pairings: { 1: [['a', 'b'], ['c', 'd']], 2: [['a', 'b'], ['c', 'd']], 3: [['a', 'b'], ['c', 'd']] },
    lastReg: 3, median: true, priorMean: 90, priorSd: 20,
  }
  const pinned: PartialWeek = { week: 2, teams: { a: { fixed: 100, starters: [] }, b: { fixed: 120, starters: [] }, c: { fixed: 50, starters: [] }, d: { fixed: 60, starters: [] } } }
  const t = Object.fromEntries(simulate(ctx, 1, 600, 3, { partial: pinned }).teams.map((x) => [x.memberId, x]))

  it('puts a team that won both in win-both only', () => {
    expect(t.b!.ifWin).not.toBeNull()
    expect([t.b!.ifMatchupOnly, t.b!.ifMedianOnly, t.b!.ifLoss]).toEqual([null, null, null])
  })
  it('separates beating the median from winning the matchup', () => {
    expect(t.a!.ifMedianOnly).not.toBeNull() // lost the matchup, beat the median
    expect([t.a!.ifWin, t.a!.ifMatchupOnly, t.a!.ifLoss]).toEqual([null, null, null])
    expect(t.d!.ifMatchupOnly).not.toBeNull() // won the matchup, missed the median
    expect([t.d!.ifWin, t.d!.ifMedianOnly, t.d!.ifLoss]).toEqual([null, null, null])
  })
  it('puts a team that lost both in lose-both only', () => {
    expect(t.c!.ifLoss).not.toBeNull()
    expect([t.c!.ifWin, t.c!.ifMatchupOnly, t.c!.ifMedianOnly]).toEqual([null, null, null])
  })
  it('still reports the combined split', () => {
    expect(t.a!.ifSplit).not.toBeNull()
    expect(t.d!.ifSplit).not.toBeNull()
  })
})
