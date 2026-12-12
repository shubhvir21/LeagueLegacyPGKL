import { describe, expect, it } from 'vitest'
import { buildStarterLine, indexGamesByTeam, type LiveFeed } from './live'
import { applyFinals, parseFinishedGames, type EspnEvent } from './situation'

const event = (state: string, date: string, away: string, home: string): EspnEvent => ({
  date,
  status: { displayClock: '0:00', period: 4, type: { state, name: 'STATUS_FINAL' } },
  competitions: [{ competitors: [
    { id: '1', homeAway: 'home', score: '10', team: { abbreviation: home } },
    { id: '2', homeAway: 'away', score: '21', team: { abbreviation: away } },
  ] }],
})

describe('a finished game the feed no longer carries', () => {
  const finished = parseFinishedGames([event('post', '2026-11-26T01:00Z', 'GB', 'LA'), event('post', '2026-11-19T01:00Z', 'KC', 'LV'), event('in', '2026-11-26T01:00Z', 'CAR', 'TB')], new Set(['2026-11-25']))
  const teams = new Set(['GB', 'LAR'])

  it("keeps only this week's finished games, with ESPN's score", () => {
    expect(finished).toEqual([expect.objectContaining({ away: 'GB', home: 'LAR', status: 'final', awayScore: 21, homeScore: 10 })])
  })

  it('leaves its players nothing left to score', () => {
    const empty: LiveFeed = { generatedAt: '', games: {} }
    const game = indexGamesByTeam(applyFinals(empty, teams, finished)).get('GB')!
    const line = buildStarterLine('12501', 4.9, { live: new Map(), sleeperProjections: { '12501': 15.34 }, gameOf: () => game })
    expect(line.projected).toBe(4.9)
  })

  it('does not add a second copy of a game the feed still has', () => {
    const feed: LiveFeed = { generatedAt: '', games: { kept: { game: { ...finished[0]!, eventId: 'kept' }, players: [] } } }
    expect(Object.keys(applyFinals(feed, teams, finished)!.games)).toEqual(['kept'])
  })
})
