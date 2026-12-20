import type { Budget, PlanningRequest, Plan } from './contracts'

type State = Pick<PlanningRequest, 'result' | 'billing'>

export function active(result: State['result']) {
  return result === 'reserved' || result === 'dispatching' || result === 'unknown'
}

export function requestBlocks(rows: State[]): Budget['blockedBy'] {
  const block: Budget['blockedBy'] = []
  if (rows.some((r) => active(r.result))) block.push('ACTIVE')
  if (rows.some((r) => r.billing === 'pending' || r.result === 'unknown')) block.push('UNKNOWN')
  if (rows.some((r) => r.billing === 'anomaly')) block.push('ANOMALY')
  return block
}

export function planStatus(
  archived: boolean,
  currentEpoch: boolean,
  current: boolean,
  confirmed: boolean,
): Plan['status'] {
  if (archived) return 'archived'
  if (!currentEpoch) return 'outdated'
  if (!current) return 'historical'
  return confirmed ? 'confirmed' : 'draft'
}

// The transaction owns a freshly decoded snapshot. Only an authoritative
// correction can release funds once contradictory evidence has been seen.
export function settle(r: PlanningRequest, amount: number) {
  if (r.billing === 'anomaly') return
  if (r.settledJpy !== null && r.settledJpy !== amount) {
    r.billing = 'anomaly'
    return
  }
  r.settledJpy = amount
  r.heldJpy = 0
  r.overrunJpy = Math.max(0, amount - r.quote.softLimitJpy)
  r.billing = amount ? 'settled' : 'released'
}
