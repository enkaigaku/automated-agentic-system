import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { usageSchema, type Ticket } from '@research/planning'
import type { Database } from '../open'
import { planningBindings, planningEvents, planningRequests, planningTransfers } from '../schema'
import { collectClosed } from './service'
import { digest, requestRow, updateRequest } from './storage'
import { finishTransfer, recordAbsence } from './transfers'

const reference = z.strictObject({
  requestId: z.uuid(),
  callId: z.uuid(),
  configVersion: z.string().min(1),
  evidenceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  confirmedAt: z.iso.datetime(),
  source: z.enum(['provider-log', 'host-trace']),
})
const evidence = z.discriminatedUnion('kind', [
  reference.extend({ kind: z.literal('not-sent') }),
  reference.extend({
    kind: z.literal('usage'),
    source: z.literal('provider-log'),
    upstreamId: z.string().regex(/^msg_[a-zA-Z0-9_-]{1,156}$/),
    usage: usageSchema,
  }),
])

// Operator-only input. No HTTP route or planner tool can supply this evidence.
export function reconcileTransfer(db: Database, raw: unknown, now = Date.now()) {
  const proof = evidence.parse(raw)
  const { requestId, callId, configVersion } = proof
  return db.transaction(
    (tx) => {
      const row = tx.select().from(planningRequests).where(eq(planningRequests.id, requestId)).get()
      if (!row) throw Error('没有对应请求')
      const { request: r, attemptId } = requestRow(tx, row.projectId, requestId)
      const eventId = 'manual:' + proof.evidenceSha256
      const hash = digest(proof)
      const existing = tx
        .select()
        .from(planningEvents)
        .where(eq(planningEvents.eventId, eventId))
        .get()
      if (existing) {
        if (existing.requestId !== requestId || existing.digest !== hash)
          throw Error('核对证据冲突')
        return r.billing
      }
      const b = tx
        .select()
        .from(planningBindings)
        .where(eq(planningBindings.quoteId, row.quoteId))
        .get()
      const calls = tx
        .select()
        .from(planningTransfers)
        .where(eq(planningTransfers.requestId, requestId))
        .all()
      const missing = calls.filter((c) => !c.usage)
      const at = Date.parse(proof.confirmedAt)
      if (
        !b?.instanceId ||
        b.providerId !== 'anthropic-api-v1' ||
        b.configVersion !== configVersion ||
        b.closedAt === null ||
        !b.usageEventId ||
        b.claimedAt === null ||
        at > now ||
        at < b.closedAt ||
        missing.length !== 1 ||
        missing[0].callId !== callId ||
        at < missing[0].startedAt + 90000 ||
        calls.some((c) => c.conflict) ||
        r.requestId !== requestId ||
        r.quote.projectId !== row.projectId ||
        r.quote.quoteId !== b.quoteId ||
        r.quote.mode !== 'api_usage' ||
        r.quote.configVersion !== configVersion ||
        r.result !== 'stopped' ||
        !r.stop ||
        r.billing !== 'pending' ||
        r.invoice ||
        r.usage
      )
        throw Error('请求不符合离线核对条件')
      const ticket: Ticket = {
        providerId: b.providerId,
        instanceId: b.instanceId,
        attemptId,
        requestId,
        quote: r.quote,
      }
      if (proof.kind === 'not-sent') {
        if (calls.length === 1 && r.estimateJpy) throw Error('已有正向估算，需核实用量')
        recordAbsence(tx, ticket, callId, eventId, now)
      } else if (!finishTransfer(tx, ticket, callId, proof.upstreamId, proof.usage, now))
        throw Error('用量证据冲突')
      tx.insert(planningEvents)
        .values({ eventId, requestId, digest: hash, at: now, kind: 'manualReview' })
        .run()
      updateRequest(
        tx,
        r,
        new Date(now).toISOString(),
        'manualReview',
        proof.kind === 'usage' ? 'USAGE_CONFIRMED' : 'NOT_SENT',
      )
      collectClosed(tx, ticket, { enabled: false, reason: '离线核对' }, now)
      const { request } = requestRow(tx, row.projectId, requestId)
      if (request.billing !== 'released' && request.billing !== 'settled')
        throw Error('无法完成核对')
      return request.billing
    },
    { behavior: 'immediate' },
  )
}
