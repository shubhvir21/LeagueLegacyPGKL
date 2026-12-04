import { describe, expect, it } from 'vitest'
import { lineupRows, type StarterLine } from './live'

const line = (playerId: string) => ({ playerId, actual: 0, projected: 0 }) as StarterLine

describe('pairing two lineups for the matchup view', () => {
  it('keeps rows lined up by slot when one team leaves a slot empty', () => {
    const rows = lineupRows(['q1', '0', 'w1'], [line('q1'), line('w1')], ['q2', 'r2', 'w2'], [line('q2'), line('r2'), line('w2')])
    expect(rows.map(([x, y]) => [x?.playerId ?? null, y?.playerId ?? null])).toEqual([['q1', 'q2'], [null, 'r2'], ['w1', 'w2']])
  })
})
