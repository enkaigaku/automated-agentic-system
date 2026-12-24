import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { cost, identity, usageSchema, type Ticket, type Envelope } from '@research/planning'
import {
  planningEvents,
  planningBindings as bindings,
  planningTransfers as transfers,
} from '../schema'
import { digest, type Store } from './storage'

function binding(tx: Store, t: Ticket) {
  const b = tx.select().from(bindings).where(eq(bindings.quoteId, t.quote.quoteId)).get()
  if (
    !b ||
    b.providerId !== t.providerId ||
    b.instanceId !== t.instanceId ||
    b.configVersion !== t.quote.configVersion
  )
    throw Error('通道绑定不符')
  return b
}

function calls(tx: Store, t: Ticket) {
  const rows = tx.select().from(transfers).where(eq(transfers.requestId, t.requestId)).all()
  if (
    rows.some(
      (r) =>
        r.attemptId !== t.attemptId ||
        r.instanceId !== t.instanceId ||
        r.configVersion !== t.quote.configVersion ||
        r.providerId !== t.providerId,
    )
  )
    throw Error('转发归属不符')
  return rows
}

// The permit remains in the journal. Only a host-side finding bound to this
// specific attempt can exclude it from the billable set.
function absenceId(t: Ticket, callId: string) {
  return JSON.stringify(['notSent', t.providerId, t.requestId, t.attemptId, t.instanceId, callId])
}

function excluded(tx: Store, t: Ticket, callId: string) {
  const entry = tx
    .select()
    .from(planningEvents)
    .where(eq(planningEvents.eventId, absenceId(t, callId)))
    .get()
  return entry?.requestId === t.requestId && entry.kind === 'notSent'
}

export function recordAbsence(
  tx: Store,
  t: Ticket,
  callId: string,
  reference: string,
  now: number,
) {
  const row = calls(tx, t).find((r) => r.callId === callId)
  if (!row || row.usage || row.conflict) throw Error('无法确认未发出')
  tx.insert(planningEvents)
    .values({
      eventId: absenceId(t, callId),
      requestId: t.requestId,
      kind: 'notSent',
      at: now,
      digest: digest([row, reference]),
    })
    .run()
}

function billable(tx: Store, t: Ticket) {
  return calls(tx, t).filter((row) => row.conflict || row.usage || !excluded(tx, t, row.callId))
}

export function noneSent(tx: Store, t: Ticket) {
  return binding(tx, t).closedAt !== null && calls(tx, t).length > 0 && !billable(tx, t).length
}

// A committed permit means "possibly sent", even if the host dies before fetch.
export function reserveTransfer(tx: Store, t: Ticket, callId: string, now: number) {
  const b = binding(tx, t)
  if (
    b.closedAt !== null ||
    b.claimedAt === null ||
    now >= b.claimedAt + 90000 ||
    !z.uuid().safeParse(callId).success ||
    calls(tx, t).some((r) => !r.usage || r.conflict)
  )
    return false
  const { requestId, providerId, attemptId, instanceId, quote } = t
  return (
    tx
      .insert(transfers)
      .values({
        callId,
        requestId,
        providerId,
        attemptId,
        instanceId,
        configVersion: quote.configVersion,
        startedAt: now,
      })
      .onConflictDoNothing()
      .run().changes === 1
  )
}

export function finishTransfer(
  tx: Store,
  t: Ticket,
  callId: string,
  upstreamId: string,
  raw: unknown,
  now: number,
) {
  binding(tx, t)
  const row = calls(tx, t).find((r) => r.callId === callId)
  if (!row || !/^[-a-zA-Z0-9_.:]{1,160}$/.test(upstreamId)) throw Error('无效转发')
  const usage = usageSchema
    .parse(raw)
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0))
  cost(t.quote, usage)
  const body = JSON.stringify(usage)
  if (row.upstreamId === upstreamId && row.usage === body) return !row.conflict
  const existing = tx
    .select()
    .from(transfers)
    .where(and(eq(transfers.providerId, t.providerId), eq(transfers.upstreamId, upstreamId)))
    .get()
  if (existing || row.usage || row.conflict || excluded(tx, t, callId)) {
    tx.update(transfers)
      .set({ conflict: row.conflict ?? digest([upstreamId, usage]) })
      .where(eq(transfers.callId, callId))
      .run()
    return false
  }
  tx.update(transfers)
    .set({ upstreamId, usage: body, completedAt: now, recordId: randomUUID() })
    .where(eq(transfers.callId, callId))
    .run()
  return true
}

export function seal(tx: Store, t: Ticket, now: number) {
  const b = binding(tx, t)
  if (b.closedAt === null)
    tx.update(bindings)
      .set({ closedAt: now, usageEventId: randomUUID() })
      .where(eq(bindings.quoteId, b.quoteId))
      .run()
}

export function checkTransfers(tx: Store, t: Ticket, event: Envelope) {
  const { signal, proof } = event
  const rows = billable(tx, t)
  if (signal.kind === 'result' && !rows.length) throw Error('缺少转发')
  if (signal.kind === 'failed' && signal.reason === 'NOT_SENT' && rows.length)
    throw Error('存在转发许可')
  if (!proof) return
  if (
    binding(tx, t).closedAt === null ||
    rows.length !== proof.records.length ||
    rows.some((row) => row.conflict || !proof.records.some((rec) => rec.callId === row.callId))
  )
    throw Error('不完整的调用集合')
  if (signal.kind === 'usage' && rows.some((row) => !row.usage)) throw Error('存在未核清转发')
}

// Reconstruct one stable event on restart. A closed set can still receive late usage.
export function finalUsage(tx: Store, t: Ticket): Envelope | undefined {
  const b = binding(tx, t)
  if (b.closedAt === null || !b.usageEventId) return
  const rows = billable(tx, t)
  if (!rows.length || rows.some((r) => !r.recordId || !r.usage || r.conflict)) return
  const records = rows.map((r) => ({
    kind: 'usage' as const,
    callId: r.callId,
    recordId: r.recordId!,
    usage: usageSchema.parse(JSON.parse(r.usage!)),
  }))
  const sums = new Map<string, number>()
  for (const r of records)
    for (const { category, units } of r.usage) sums.set(category, (sums.get(category) ?? 0) + units)
  const usage = Array.from(sums, ([category, units]) => ({ category, units }))
  cost(t.quote, usage)
  return {
    ...identity(t),
    eventId: b.usageEventId,
    occurredAt: new Date(Math.max(b.closedAt, ...rows.map((r) => r.completedAt!))).toISOString(),
    signal: { kind: 'usage', usage },
    proof: { final: true, records },
  }
}
