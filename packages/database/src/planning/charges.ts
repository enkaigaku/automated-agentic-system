import { and, eq, desc } from 'drizzle-orm'
import {
  proofSchema,
  settlementBasis,
  cost,
  invoiceCost,
  type Envelope,
  type PlanningRequest,
  type Proof,
} from '@research/planning'
import { planningCalls, planningEvidence } from '../schema'
import { digest, type Store } from './storage'

export function eventKey(providerId: string, id: string) {
  return JSON.stringify([providerId, id])
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Only reorder the decoded copy. Transport order is not a billing fact.
export function normalizeCharge(event: Envelope) {
  const byCategory = (a: { category: string }, b: { category: string }) =>
    order(a.category, b.category)
  if (event.signal.kind === 'usage') event.signal.usage.sort(byCategory)
  if (!event.proof) return
  event.proof.records.sort((a, b) => order(a.callId, b.callId))
  for (const row of event.proof.records) if (row.kind === 'usage') row.usage.sort(byCategory)
}

function validate(event: Envelope, r: PlanningRequest, proof: Proof) {
  const { signal } = event
  const rows = proof.records
  if (new Set(rows.map((x) => x.callId)).size !== rows.length) throw Error('调用重复')
  const totals = new Map<string, bigint>()
  let amount = 0n
  // All allowed decimal strings have at most 62 fractional digits.
  function fixed(value: string) {
    const [n, d = ''] = value.split('.')
    return BigInt(n + d.padEnd(62, '0'))
  }
  for (const row of rows) {
    if (row.kind === 'usage' && signal.kind === 'usage') {
      cost(r.quote, row.usage)
      for (const { category, units } of row.usage)
        totals.set(category, (totals.get(category) ?? 0n) + BigInt(units))
    } else if (
      row.kind === 'invoice' &&
      signal.kind === 'invoice' &&
      row.invoice.currency === signal.invoice.currency
    ) {
      amount += fixed(row.invoice.amount)
    } else throw Error('计量类别不符')
  }
  if (signal.kind === 'usage') {
    cost(r.quote, signal.usage)
    if (signal.usage.some((x) => totals.get(x.category) !== BigInt(x.units)))
      throw Error('用量不符')
  } else if (signal.kind === 'invoice') {
    if (amount !== fixed(signal.invoice.amount)) throw Error('账单合计不符')
    invoiceCost(signal.invoice.amount, r.quote.fxJpyPerUnit)
  }
}
type Entry = typeof planningEvidence.$inferSelect
function snapshot(row: Entry) {
  return proofSchema.parse(JSON.parse(row.snapshot))
}

export function acceptCharge(tx: Store, r: PlanningRequest, event: Envelope, inspect: boolean) {
  const { proof, providerId, requestId, signal } = event
  if (!proof || !(signal.kind === 'usage' || signal.kind === 'invoice')) throw Error('证据不完整')
  validate(event, r, proof)
  const kind = signal.kind
  const rows = tx
    .select()
    .from(planningEvidence)
    .where(and(eq(planningEvidence.requestId, requestId), eq(planningEvidence.kind, kind)))
    .orderBy(desc(planningEvidence.seq))
    .all()
  const prior = rows.find((x) => x.status !== 'conflict')
  const history = rows.map(snapshot)
  const reported = digest(proof.records)
  // A provider may redeliver superseded evidence under a new transport ID.
  if (history.some((old) => digest(old.records) === reported)) return 'duplicate'
  const calls = tx.select().from(planningCalls).where(eq(planningCalls.requestId, requestId)).all()
  const known = new Set(calls.map((x) => x.callId))
  const foreign = proof.records.some((rec) => {
    const call = tx
      .select()
      .from(planningCalls)
      .where(and(eq(planningCalls.providerId, providerId), eq(planningCalls.callId, rec.callId)))
      .get()
    return call && call.requestId !== requestId
  })
  const mismatch =
    foreign ||
    (known.size > 0 &&
      (known.size !== proof.records.length || proof.records.some((x) => !known.has(x.callId)))) ||
    (signal.kind === 'invoice' && signal.invoice.currency !== r.quote.currency)
  const replaces = proof.replaces
  let status: Entry['status'] = 'accepted'
  if (replaces) {
    // Reconciliation can supersede exactly one disputed snapshot. Never
    // clear an unrelated integrity fault or reuse an old source record.
    const conflicts = r.events
      .slice(r.events.findLastIndex((x) => x.kind === 'correction') + 1)
      .filter((x) => x.kind === 'billingConflict' || x.kind === 'conflict')
    if (
      !inspect ||
      mismatch ||
      !prior ||
      conflicts.length !== 1 ||
      conflicts[0].kind !== 'billingConflict' ||
      r.billing !== 'anomaly' ||
      rows[0].status !== 'conflict' ||
      rows[1]?.seq !== prior.seq ||
      eventKey(providerId, replaces.acceptedEventId) !== prior.eventId ||
      eventKey(providerId, replaces.conflictEventId) !== rows[0].eventId ||
      history.some((snapshot) =>
        snapshot.records.some((old) =>
          proof.records.some((x) => x.callId === old.callId && x.recordId === old.recordId),
        ),
      )
    )
      throw Error('更正关系不匹配')
    status = 'correction'
    if (kind === settlementBasis[r.quote.mode]) {
      r.heldJpy = r.quote.softLimitJpy
      r.settledJpy = null
      r.overrunJpy = null
    }
    r.billing = r.settledJpy === null ? 'pending' : r.settledJpy ? 'settled' : 'released'
    if (kind === 'usage') r.usage = null
    else r.invoice = null
  } else if (mismatch || prior || r.billing === 'anomaly') {
    status = 'conflict'
    r.billing = 'anomaly'
  }
  if (status === 'accepted' && !known.size) {
    for (const { callId } of proof.records)
      tx.insert(planningCalls).values({ providerId, requestId, callId }).run()
  }
  tx.insert(planningEvidence)
    .values({
      eventId: eventKey(providerId, event.eventId),
      requestId,
      kind,
      status,
      snapshot: JSON.stringify(proof),
    })
    .run()
  return status
}
