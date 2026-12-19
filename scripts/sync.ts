// Pulls every season from Sleeper, fits the playoff-odds model, and writes the committed snapshot.
// Run: npm run sync   (also run nightly by the GitHub Action)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fetchAll, fetchMarket, type RawData } from '../src/lib/sleeper.ts'
import { lastRefresh, snapshotFutures } from '../src/lib/futures.ts'
import { buildLeague } from '../src/lib/stats.ts'
import { DEFAULT_MODEL, fitPlayers, type OddsModel } from '../src/lib/model.ts'
import { backtest, fitResid, freezeOdds } from '../src/lib/odds.ts'

const FILE = 'public/data/league.json'
const prev = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as RawData) : undefined
const raw = await fetchAll(prev)
const lg = buildLeague(raw)

// Fit player spread / bias / correlation, then the leftover team noise, then pick the
// roster-vs-scoring blend that best predicted past seasons.
const t0 = Date.now()
let model: OddsModel = { ...DEFAULT_MODEL, ...fitPlayers(lg), fittedAt: raw.syncedAt }
model.resid = fitResid(lg, model)
const bt = backtest(lg, model, [null, 0.3, 0.5, 0.7, 0.85, 1])
const best = bt.variants.filter((v) => v.weight != null).sort((a, b) => a.brier - b.brier)[0]
model = { ...model, rosterWeight: best?.weight ?? DEFAULT_MODEL.rosterWeight, backtest: bt }
raw.model = model
console.log(`Model fit in ${Date.now() - t0}ms from ${model.samples} player-weeks: rho ${model.rho}, resid ${model.resid}, weight ${model.rosterWeight}`)
for (const v of bt.variants) console.log(`  ${v.name.padEnd(13)} brier ${v.brier}  logloss ${v.logLoss}`)
console.log(`  baseline      brier ${bt.baseline}`)

// Re-fit the model before freezing so this week's snapshot uses the model it was published with.
const year = Number(raw.nflState.season)
const fw = freezeOdds(buildLeague(raw), year)
console.log(fw == null ? 'Odds not frozen (next week already kicked off or season over).' : `Froze ${year} odds after week ${fw}.`)

// Futures: preseason market (ADP) for every season the league has history before, refreshed
// on the 1st and 15th for the upcoming one; then publish new lines on those days.
raw.market = prev?.market ?? raw.market ?? {}
const draftedBase = Number([...raw.seasons].reverse().find((s) => (s.draft?.picks?.length ?? 0) > 0)?.league.season)
const ids = new Set(Object.keys(raw.players))
for (let y = Number(raw.seasons[0].league.season) + 1; y <= draftedBase + 1; y++) {
  const have = raw.market[String(y)]
  const stale = !have || (y === draftedBase + 1 && Date.parse(have.asOf) < lastRefresh(new Date()).getTime())
  if (!stale) continue
  try { raw.market[String(y)] = await fetchMarket(y, ids); console.log(`Market ${y}: ${Object.keys(raw.market[String(y)].adp).length} players with ADP`) }
  catch (e) { console.log(`Market ${y} unavailable: ${(e as Error).message}`) }
}
raw.futures = prev?.futures ?? raw.futures
console.log(snapshotFutures(buildLeague(raw), raw.syncedAt) ? 'Published new futures lines.' : 'Futures lines already published for this half-month.')

mkdirSync('public/data', { recursive: true })
writeFileSync(FILE, JSON.stringify(raw))
console.log(`Synced ${raw.seasons.length} seasons (${lg.games.length} games) at ${raw.syncedAt}`)
