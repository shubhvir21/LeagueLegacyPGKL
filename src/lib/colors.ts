// Team colors: one fixed color per franchise (keyed by Sleeper user id), used everywhere a team
// is drawn — Elo chart and race, trend lines, odds charts. Past managers get muted colors of their own.

export const TEAM_COLORS: Record<string, string> = {
  '995010680845611008': '#FFD700', // shubhvir — gold
  '1120900070515351552': '#FF8C1A', // bgrable72 — bright orange
  '850566842681516032': '#D62828', // nottent — red
  '995158994815664128': '#785EF0', // eish — violet (original palette)
  '827227714577620992': '#87CEEB', // kunalpatel32 — light blue
  '1120898664945352704': '#0072B2', // cgerdeman21 — blue (original palette)
  '735999210972934144': '#FF69B4', // JamieOlson — bright pink
  '810040551452827648': '#DDD8CC', // mjb3126 — off-white (softer than pure white)
  '995386750237249536': '#A6A6A6', // FerdaOneTime69 — light gray
  '1362926939144228864': '#009E73', // gr8fuld3ad — green (kept from the old palette)
}

// Past managers, by name: muted so they read as faded next to current teams.
const ARCHIVED_COLORS: Record<string, string> = {
  jaxmass: '#7D8BA0', // slate
  JackGolden: '#A6787F', // dusty rose
  diegouribe: '#6E9C94', // muted teal
}

const FALLBACK = ['#7D8BA0', '#A6787F', '#6E9C94', '#9C8F6E']

/** A franchise's color; unknown ids get a stable muted fallback. */
export function teamColor(id: string): string {
  if (TEAM_COLORS[id]) return TEAM_COLORS[id]
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return FALLBACK[h % FALLBACK.length]
}

/** A past manager's color, by their name. */
export function archivedColor(name: string): string {
  return ARCHIVED_COLORS[name] ?? teamColor(name)
}
