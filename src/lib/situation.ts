// Live game situation (clock, possession, down & distance) from ESPN's public scoreboard, which allows browser CORS.
// The odds Worker only knows score and quarter, so this is a separate, display-only feed keyed by NFL team.
import { normalizeTeam, type LiveFeed, type LiveGame } from './live'
import { etDate } from './scope'

const SCOREBOARD_URL = 'https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard'

type GameInfo = LiveGame['game']

export interface GameSituation {
  clock: string // e.g. "9:17"
  period: number
  isHalftime: boolean
  downDistance: string | null // e.g. "1st & Goal at SF 1"; null between plays (timeout, punt, kickoff)
  possessionTeam: string | null // normalized abbreviation of the team with the ball
  isRedZone: boolean
}

interface EspnCompetitor { id: string; homeAway?: 'home' | 'away'; score?: string; team: { abbreviation: string } }
export interface EspnEvent {
  date: string
  status: { displayClock: string; period: number; type: { state: string; name: string } }
  competitions: {
    competitors: EspnCompetitor[]
    situation?: { downDistanceText?: string; possession?: string; isRedZone?: boolean }
  }[]
}

/**
 * The teams whose game on one of the given dates is over. A team that finished last week says nothing
 * about this week's games, which are still to be played.
 */
export function parseFinishedTeams(events: EspnEvent[], dates: Set<string>): Set<string> {
  const teams = events.filter((e) => e.status.type.state === 'post' && dates.has(etDate(e.date))).flatMap((e) => e.competitions[0].competitors.map((c) => normalizeTeam(c.team.abbreviation)))
  return new Set(teams)
}

/** This week's finished games as ESPN reports them. */
export function parseFinishedGames(events: EspnEvent[], dates: Set<string>): GameInfo[] {
  return events.filter((e) => e.status.type.state === 'post' && dates.has(etDate(e.date))).flatMap((e) => {
    const competitors = e.competitions[0].competitors
    const away = competitors.find((c) => c.homeAway === 'away')
    const home = competitors.find((c) => c.homeAway === 'home')
    if (!away || !home) return []
    const awayTeam = normalizeTeam(away.team.abbreviation), homeTeam = normalizeTeam(home.team.abbreviation)
    return [{ eventId: `espn-${awayTeam}-${homeTeam}`, away: awayTeam, home: homeTeam, startsAt: e.date, status: 'final' as const, period: e.status.period, awayScore: Number(away.score), homeScore: Number(home.score) }]
  })
}

const matchupKey = (game: GameInfo) => `${etDate(game.startsAt)} ${normalizeTeam(game.away)} ${normalizeTeam(game.home)}`

function missingGames(carried: GameInfo[], finished: GameInfo[]): LiveFeed['games'] {
  const known = new Set(carried.map(matchupKey))
  return Object.fromEntries(finished.filter((game) => !known.has(matchupKey(game))).map((game) => [game.eventId, { game, players: [] }]))
}

export function parseSituations(events: EspnEvent[]): Map<string, GameSituation> {
  const out = new Map<string, GameSituation>()
  for (const event of events) {
    if (event.status.type.state !== 'in') continue
    const comp = event.competitions[0]
    const possessor = comp.competitors.find((c) => c.id === comp.situation?.possession)
    const situation: GameSituation = {
      clock: event.status.displayClock,
      period: event.status.period,
      isHalftime: event.status.type.name === 'STATUS_HALFTIME',
      downDistance: comp.situation?.downDistanceText ?? null,
      possessionTeam: possessor ? normalizeTeam(possessor.team.abbreviation) : null,
      isRedZone: comp.situation?.isRedZone ?? false,
    }
    for (const c of comp.competitors) out.set(normalizeTeam(c.team.abbreviation), situation)
  }
  return out
}

/**
 * The odds feed can lag minutes behind a final whistle, leaving its last in-game "remaining" points on finished players.
 * It also drops finished early games, leaving only a team's next-week game (status scheduled) to match against.
 * ESPN's scoreboard is this week's authority, so a live game with both teams finished, or any game involving a team
 * that already finished this week (it can only be a future week's), is closed out: status final, nothing remaining.
 * A finished game the feed no longer carries at all is added back, so its players are not treated as yet to play.
 */
export function applyFinals(feed: LiveFeed | null, finishedTeams: Set<string>, finishedGames: GameInfo[] = []): LiveFeed | null {
  if (!feed || finishedTeams.size === 0) return feed
  const isFinished = (abbr: string) => finishedTeams.has(normalizeTeam(abbr))
  const games = Object.fromEntries(Object.entries(feed.games).map(([id, lg]) => {
    const { status, home, away } = lg.game
    const isOver = (status === 'live' && isFinished(home) && isFinished(away)) || (status === 'scheduled' && (isFinished(home) || isFinished(away)))
    return [id, isOver ? { game: { ...lg.game, status: 'final' as const }, players: lg.players.map((r) => ({ ...r, remaining: 0, projected: r.actual })) } : lg]
  }))
  return { ...feed, games: { ...games, ...missingGames(Object.values(games).map((g) => g.game), finishedGames) } }
}

export interface EspnSnapshot { events: EspnEvent[]; situations: Map<string, GameSituation> }

export async function fetchEspnSnapshot(): Promise<EspnSnapshot> {
  const res = await fetch(SCOREBOARD_URL)
  if (!res.ok) throw new Error(`ESPN scoreboard returned ${res.status}, expected 200`)
  const body = (await res.json()) as { events: EspnEvent[] }
  return { events: body.events, situations: parseSituations(body.events) }
}
