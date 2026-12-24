import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import {
  PlanningError,
  active,
  settle,
  settlementBasis,
  type TransferReceipt,
  type DeliveryFailure,
  cost,
  invoiceCost,
  stopReason,
  decodeEvent,
  identity,
  requestSchema,
  type PlanningRequest,
  type Provider,
  type Ticket,
  type PlanningSignal,
  type Capability,
} from '@research/planning'
import type { Database } from '../open'
import {
  recordAbsence,
  noneSent,
  reserveTransfer,
  finishTransfer,
  seal,
  checkTransfers,
  finalUsage,
} from './transfers'
import { acceptCharge, eventKey, normalizeCharge } from './charges'
import { planningEvents, planningRequests, planningBindings } from '../schema'
import { readPlanning, requestRow, updateRequest, cancel, digest, type Store } from './storage'
import { availability, checkQuote, writePlanning, newVersion, type Operation } from './commands'

function claim(
  tx: Store,
  id: string,
  rid: string,
  cap: Capability,
  now: number,
  providerId: string,
): Ticket | null {
  const row = requestRow(tx, id, rid)
  const r = row.request,
    at = new Date(now).toISOString()
  if (r.result !== 'reserved') return null
  const o = readPlanning(tx, id, cap)
  try {
    const binding = tx
      .select()
      .from(planningBindings)
      .where(eq(planningBindings.quoteId, r.quote.quoteId))
      .get()
    if (binding?.providerId !== providerId || binding.instanceId)
      throw new PlanningError('QUOTE_CHANGED', '计费通道不匹配')
    checkQuote(r.quote, o, cap, now)
    if (
      o.budget.shortfallJpy ||
      o.budget.blockedBy.some((k) => k !== 'ACTIVE' && k !== 'INSUFFICIENT')
    )
      throw new PlanningError('BILLING_BLOCKED', '费用待核对')
  } catch (err) {
    if (!(err instanceof PlanningError)) throw err
    cancel(tx, r, at, 'invalidated')
    return null
  }
  r.result = 'dispatching'
  updateRequest(tx, r, at, 'dispatching')
  const instanceId = randomUUID()
  tx.update(planningBindings)
    .set({ instanceId, claimedAt: now })
    .where(eq(planningBindings.quoteId, r.quote.quoteId))
    .run()
  return { providerId, instanceId, requestId: rid, attemptId: row.attemptId, quote: r.quote }
}

function advance(tx: Store, r: PlanningRequest, s: PlanningSignal, at: string, cap: Capability) {
  const q = r.quote
  if (s.kind === 'usage') {
    const { usage } = s
    if (r.usage && digest(r.usage) !== digest(usage)) {
      r.billing = 'anomaly'
      return
    }
    const amount = cost(q, usage)
    r.usage = usage
    if (settlementBasis[q.mode] === 'usage') settle(r, amount)
    if (r.result === 'dispatching' && amount >= q.softLimitJpy)
      advance(tx, r, { kind: 'progress', estimateJpy: amount }, at, cap)
    return
  }
  if (s.kind === 'invoice') {
    if (
      s.invoice.currency !== q.currency ||
      (r.invoice && digest(r.invoice) !== digest(s.invoice))
    ) {
      r.billing = 'anomaly'
      return
    }
    r.invoice = s.invoice
    if (settlementBasis[q.mode] === 'invoice')
      settle(r, invoiceCost(s.invoice.amount, q.fxJpyPerUnit))
    return
  }
  if (!active(r.result)) return
  if (s.kind === 'progress' || s.kind === 'stop') {
    if (s.kind === 'progress') r.estimateJpy = Math.max(r.estimateJpy ?? 0, s.estimateJpy)
    let reason = s.kind === 'stop' ? s.reason : stopReason(q.softLimitJpy, r.estimateJpy ?? 0)
    if (!reason && r.result === 'dispatching') {
      const { budget } = readPlanning(tx, q.projectId, cap)
      if (budget.limitJpy === null || budget.shortfallJpy > 0) reason = 'BALANCE'
    }
    if (reason && !r.stop) {
      r.stop = { at, reason, estimateJpy: r.estimateJpy }
      r.reason = reason
      r.result = 'unknown'
    }
  } else if (s.kind === 'unknown') {
    r.result = 'unknown'
  } else if (s.kind === 'failed') {
    r.result = r.stop ? 'stopped' : 'failed'
    r.reason = r.stop?.reason ?? s.reason
    if (s.reason === 'NOT_SENT') settle(r, 0)
  } else if (r.stop) r.result = 'stopped'
  else {
    const o = readPlanning(tx, q.projectId, cap)
    if (o.budget.blockedBy.includes('ARCHIVED') || digest(q.basis) !== digest(o.basis)) {
      r.result = 'stale'
      r.reason = '项目或计划已更新'
    } else {
      r.resultVersion = newVersion(tx, q.projectId, q.input, s.content, at, r.requestId).version
      r.result = 'succeeded'
    }
  }
}

function normalizedProof(tx: Store, ticket: Ticket) {
  const event = finalUsage(tx, ticket)
  if (event) {
    const decoded = decodeEvent(event)
    normalizeCharge(decoded)
    return decoded.proof
  }
  return undefined
}

function receive(
  tx: Store,
  ticket: Ticket,
  raw: unknown,
  cap: Capability,
  now: number,
  inspect = false,
) {
  const at = new Date(now).toISOString()
  const { request: r, attemptId } = requestRow(tx, ticket.quote.projectId, ticket.requestId)
  const event = decodeEvent(raw)
  if (
    event.attemptId !== attemptId ||
    event.requestId !== r.requestId ||
    event.providerId !== ticket.providerId ||
    event.instanceId !== ticket.instanceId ||
    event.projectId !== r.quote.projectId
  )
    throw Error('事件归属不匹配')
  const eventId = eventKey(event.providerId, event.eventId)
  const previous = tx.select().from(planningEvents).where(eq(planningEvents.eventId, eventId)).get()
  // An edited draft no longer contains the original AI result. Compare the
  // receipt of that result, independent of transport retries and manual saves.
  const { requestId, signal } = event
  normalizeCharge(event)
  const hash = digest([requestId, attemptId, signal, event.proof])
  if (previous) {
    if (previous.digest !== hash) {
      r.billing = 'anomaly'
      updateRequest(tx, r, at, 'conflict')
    }
    return r
  }
  if (r.quote.mode === 'api_usage') {
    checkTransfers(tx, ticket, event)
    if (
      signal.kind === 'usage' &&
      !r.usage &&
      digest(event.proof) !== digest(normalizedProof(tx, ticket))
    )
      throw Error('用量不符')
  }
  const original =
    signal.kind === 'result'
      ? tx
          .select()
          .from(planningEvents)
          .where(and(eq(planningEvents.requestId, requestId), eq(planningEvents.kind, 'result')))
          .get()
      : undefined
  tx.insert(planningEvents)
    .values({
      eventId,
      requestId,
      kind: signal.kind,
      digest: hash,
      at: Date.parse(event.occurredAt),
    })
    .run()
  const decision = event.proof ? acceptCharge(tx, r, event, inspect) : null
  if (decision === 'duplicate') return r
  const inconsistent = original && original.digest !== hash
  if (decision === 'conflict' || inconsistent) r.billing = 'anomaly'
  else advance(tx, r, signal, at, cap)
  if (r.result !== 'dispatching' && r.billing === 'held') r.billing = 'pending'
  updateRequest(
    tx,
    r,
    at,
    inconsistent
      ? 'conflict'
      : decision === 'conflict'
        ? 'billingConflict'
        : decision === 'correction'
          ? 'correction'
          : event.signal.kind,
    r.reason,
  )
  return r
}

export function collectClosed(tx: Store, ticket: Ticket, cap: Capability, now: number) {
  const e = finalUsage(tx, ticket)
  if (e) receive(tx, ticket, e, cap, now, true)
  else if (noneSent(tx, ticket)) {
    const { request: r } = requestRow(tx, ticket.quote.projectId, ticket.requestId)
    if (r.billing === 'pending' && !r.usage && !r.invoice) {
      settle(r, 0)
      updateRequest(tx, r, new Date(now).toISOString(), 'released', 'NOT_SENT')
    }
  }
}

export function planningService(db: Database, provider: Provider, clock = Date.now) {
  // Scope scans to the original provider. A restart may inspect claimed
  // attempts but only unclaimed reservations may cross the dispatch gate.
  function pending(startup: boolean, projectId?: string) {
    return db
      .select({
        projectId: planningRequests.projectId,
        requestId: planningRequests.id,
        snapshot: planningRequests.snapshot,
        check: planningRequests.checkPending,
      })
      .from(planningRequests)
      .innerJoin(planningBindings, eq(planningBindings.quoteId, planningRequests.quoteId))
      .where(
        and(
          eq(planningBindings.providerId, provider.id),
          projectId ? eq(planningRequests.projectId, projectId) : undefined,
        ),
      )
      .all()
      .flatMap((row) => {
        const r = requestSchema.parse(JSON.parse(row.snapshot))
        const dispatch = r.result === 'reserved'
        const uncertain = active(r.result) || r.billing === 'pending' || r.billing === 'held'
        if (r.result === 'cancelled' || (!dispatch && !row.check && !(startup && uncertain)))
          return []
        return [{ projectId: row.projectId, requestId: row.requestId, dispatch }]
      })
  }
  function capability(): Capability {
    try {
      return availability(provider.capabilities(), clock())
    } catch {
      return { enabled: false, reason: '无法核对计价配置。' }
    }
  }
  function atomic<T>(fn: (s: Store) => T) {
    return db.transaction(fn, { behavior: 'immediate' })
  }
  function consume(ticket: Ticket, signal: PlanningSignal) {
    return atomic((tx) =>
      receive(
        tx,
        ticket,
        {
          ...identity(ticket),
          occurredAt: new Date(clock()).toISOString(),
          eventId: randomUUID(),
          signal,
        },
        capability(),
        clock(),
      ),
    )
  }
  const timeoutMs = 90_000
  async function process(
    ticket: Ticket,
    inspect: boolean,
    shutdown?: AbortSignal,
    claimedAt?: number | null,
  ) {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs)
    })
    let stop: () => void = () => {}
    const closing = new Promise<'closing'>((resolve) => {
      stop = () => resolve('closing')
      shutdown?.addEventListener('abort', stop, { once: true })
    })
    const api = ticket.quote.mode === 'api_usage'
    function collect(tx: Store) {
      collectClosed(tx, ticket, capability(), clock())
    }
    const complete: TransferReceipt = (callId, upstreamId, usage) => {
      if (!api) throw Error('计价方式不符')
      atomic((tx) => {
        if (!finishTransfer(tx, ticket, callId, upstreamId, usage, clock())) {
          const { request } = requestRow(tx, ticket.quote.projectId, ticket.requestId)
          request.billing = 'anomaly'
          updateRequest(tx, request, new Date(clock()).toISOString(), 'conflict')
        } else collect(tx)
      })
    }
    function forward(estimate: number | null, callId?: string, failure?: DeliveryFailure) {
      if (controller.signal.aborted || shutdown?.aborted) return false
      try {
        const state = atomic((tx) => {
          const r = requestRow(tx, ticket.quote.projectId, ticket.requestId).request
          if (r.result !== 'dispatching' || r.stop || r.billing === 'anomaly') return null
          const cap = capability(),
            now = clock()
          let allowed = estimate !== null && Number.isSafeInteger(estimate) && estimate >= 0
          try {
            checkQuote(r.quote, readPlanning(tx, r.quote.projectId, cap), cap, now)
          } catch {
            allowed = false
          }
          const signal: PlanningSignal =
            allowed && estimate !== null
              ? { kind: 'progress', estimateJpy: estimate }
              : { kind: 'stop', reason: 'MONITOR_LOST' }
          const progress = receive(
            tx,
            ticket,
            {
              ...identity(ticket),
              eventId: randomUUID(),
              occurredAt: new Date(now).toISOString(),
              signal,
            },
            cap,
            now,
          )
          if (api && failure && estimate === null && !callId) {
            const { issue } = failure
            if (issue === 'CONNECT_REFUSED' || issue === 'DNS_FAILED')
              recordAbsence(tx, ticket, failure.callId, issue, now)
            updateRequest(tx, progress, new Date(now).toISOString(), 'deliveryFailure', issue)
          }
          if (
            api &&
            callId !== undefined &&
            progress.result === 'dispatching' &&
            !reserveTransfer(tx, ticket, callId, now)
          )
            return null
          return progress
        })
        return state?.result === 'dispatching' && !state.stop
      } catch {
        controller.abort()
        return false
      }
    }
    async function drain() {
      const stream = inspect
        ? provider.inspect(ticket, controller.signal)
        : provider.generate(ticket, controller.signal, forward, api ? complete : undefined)
      for await (const raw of stream) {
        if (controller.signal.aborted) break
        let r: PlanningRequest
        try {
          r = atomic((tx) => receive(tx, ticket, raw, capability(), clock(), inspect))
        } catch (error) {
          controller.abort()
          atomic((tx) => {
            const { request } = requestRow(tx, ticket.quote.projectId, ticket.requestId)
            updateRequest(
              tx,
              request,
              new Date(clock()).toISOString(),
              'eventRejected',
              '事件未接纳，待核对',
            )
          })
          throw error
        }
        if (!inspect && (r.stop || r.billing === 'anomaly')) {
          controller.abort()
          break
        }
      }
    }
    try {
      // Aborting an iterator does not guarantee its next() will ever settle.
      const end = await Promise.race([drain(), deadline, closing])
      if (end) {
        controller.abort()
        if (!inspect)
          consume(ticket, { kind: 'stop', reason: end === 'timeout' ? 'TIMEOUT' : 'MONITOR_LOST' })
        return false
      }
      return true
    } catch {
      controller.abort()
      if (!inspect) consume(ticket, { kind: 'unknown' })
      return false
    } finally {
      shutdown?.removeEventListener('abort', stop)
      clearTimeout(timer)
      if (api)
        atomic((tx) => {
          const state = requestRow(tx, ticket.quote.projectId, ticket.requestId).request
          if (
            !inspect ||
            state.result !== 'dispatching' ||
            (claimedAt != null && clock() >= claimedAt + timeoutMs)
          ) {
            seal(tx, ticket, clock())
            collect(tx)
            // No late result can be published once a stop was recorded.
            if (state.stop && state.result === 'unknown') {
              const now = clock()
              receive(
                tx,
                ticket,
                {
                  ...identity(ticket),
                  eventId: randomUUID(),
                  occurredAt: new Date(now).toISOString(),
                  signal: { kind: 'failed', reason: 'INTERRUPTED' },
                },
                capability(),
                now,
              )
            }
          }
        })
      const r = requestRow(db, ticket.quote.projectId, ticket.requestId).request
      // Another process may still own a live query. An empty lookup does not
      // imply disconnect until the original execution window is over.
      if (
        r.result === 'dispatching' &&
        (!inspect || claimedAt == null || clock() >= claimedAt + timeoutMs)
      )
        consume(ticket, { kind: 'unknown' })
    }
  }
  async function run(id: string, rid: string, shutdown?: AbortSignal) {
    if (shutdown?.aborted) return
    const ticket = atomic((tx) => claim(tx, id, rid, capability(), clock(), provider.id))
    if (ticket) await process(ticket, false, shutdown)
  }
  async function inspect(id: string, rid: string, shutdown?: AbortSignal) {
    if (shutdown?.aborted) return
    const row = requestRow(db, id, rid)
    if (['cancelled', 'reserved'].includes(row.request.result)) return
    const binding = db
      .select()
      .from(planningBindings)
      .where(eq(planningBindings.quoteId, row.quoteId))
      .get()
    if (!binding?.instanceId || binding.providerId !== provider.id)
      throw new PlanningError('PROVIDER_UNAVAILABLE', '请通过原通道核对。', 503)
    const completed = await process(
      {
        providerId: provider.id,
        instanceId: binding.instanceId,
        requestId: rid,
        attemptId: row.attemptId,
        quote: row.request.quote,
      },
      true,
      shutdown,
      binding.claimedAt,
    )
    if (completed && row.checkPending)
      db.update(planningRequests)
        .set({ checkPending: false })
        .where(eq(planningRequests.id, rid))
        .run()
  }
  return {
    pending,
    run,
    inspect,
    read: (id: string) => db.transaction((tx) => readPlanning(tx, id, capability())),
    request: (id: string, rid: string) => requestRow(db, id, rid).request,
    write: (id: string, key: string, op: Operation, body?: unknown, target = '') =>
      atomic((tx) =>
        writePlanning(tx, id, key, op, body, target, capability(), clock(), provider.id),
      ),
  }
}
