import { randomUUID } from 'node:crypto'
import { eq, and } from 'drizzle-orm'
import { z } from 'zod'
import {
  acceptanceSchema,
  basisSchema,
  planBasisSchema,
  editSchema,
  quoteSchema,
  profileSchema,
  configSchema,
  planSchema,
  receiptSchema,
  requestSchema,
  inputSchema,
  riskVersion,
  riskNotice,
  cost,
  PlanningError,
  type Capability,
  type Overview,
  type Plan,
  type Content,
  type Profile,
  type Quote,
} from '@research/planning'
import {
  planningBindings,
  planningQuotes,
  planningRequests,
  planningReceipts,
  planVersions,
} from '../schema'
import {
  cancel,
  digest,
  head,
  invalidate,
  project,
  putHead,
  readPlanning,
  requestRow,
  requireBasis,
  type Store,
} from './storage'

export type Operation =
  'quote' | 'decline' | 'authorize' | 'revoke' | 'reconcile' | 'save' | 'confirm'

export function newVersion(
  tx: Store,
  id: string,
  input: Plan['input'],
  content: Content,
  at: string,
  requestId: string | null,
) {
  const h = head(tx, id)
  const version = h.last + 1
  const plan = planSchema.parse({
    version,
    revision: 1,
    input,
    projectVersion: project(tx, id).version,
    content,
    source: requestId ? 'ai' : 'manual',
    createdAt: at,
    savedAt: at,
    confirmedAt: null,
    status: 'draft',
  })
  tx.insert(planVersions)
    .values({ projectId: id, version, epoch: h.epoch, requestId, snapshot: JSON.stringify(plan) })
    .run()
  putHead(tx, { ...h, current: version, last: version })
  return plan
}

function revise(tx: Store, o: Overview, key: string, at: string, change?: Content) {
  const projectId = o.projectId
  let plan = o.versions[0]
  if (!plan || !o.basis.plan) throw new PlanningError('READ_ONLY', '无适用计划，请重新生成。')
  const changed = change ? digest(change) !== digest(plan.content) : !plan.confirmedAt
  if (changed) {
    invalidate(tx, projectId, at)
    if (change && plan.confirmedAt) plan = newVersion(tx, projectId, plan.input, change, at, null)
    else {
      if (change) plan.content = change
      else {
        plan.confirmedAt = at
        plan.status = 'confirmed'
      }
      plan.revision++
      plan.savedAt = at
      tx.update(planVersions)
        .set({ snapshot: JSON.stringify(plan) })
        .where(and(eq(planVersions.projectId, projectId), eq(planVersions.version, plan.version)))
        .run()
    }
  }
  return { key, projectId, version: plan.version, revision: plan.revision }
}

export function pricing(cap: Capability, now: number) {
  if (!cap.enabled) throw new PlanningError('PROVIDER_UNAVAILABLE', cap.reason, 503)
  const parsed = configSchema.safeParse(cap.config)
  if (
    !parsed.success ||
    Date.parse(parsed.data.validUntil) <= now ||
    Date.parse(parsed.data.fxAsOf) > now
  )
    throw new PlanningError('PROVIDER_UNAVAILABLE', '计价配置不可用。', 503)
  const { validUntil, ...profile } = parsed.data
  return { profile, validUntil: Date.parse(validUntil) }
}

export function availability(cap: Capability, now: number): Capability {
  if (!cap.enabled) return cap
  try {
    amount(pricing(cap, now).profile)
    return cap
  } catch (error) {
    if (error instanceof PlanningError) return { enabled: false, reason: error.message }
    throw error
  }
}

function amount(p: Profile) {
  try {
    const n = cost(p)
    if (n > 0) return n
  } catch {
    /* invalid pricing cannot be quoted */
  }
  throw new PlanningError('PROVIDER_UNAVAILABLE', '无法计算有效报价。', 503)
}

export function checkQuote(q: Quote, o: Overview, cap: Capability, now: number) {
  requireBasis(q.basis, o)
  if (Date.parse(q.expiresAt) <= now) throw new PlanningError('QUOTE_EXPIRED', '报价已过期。')
  const { profile, validUntil } = pricing(cap, now)
  const picked = profileSchema.strip().parse(q)
  if (
    digest(profile) !== digest(picked) ||
    Date.parse(q.expiresAt) > validUntil ||
    amount(profile) !== q.softLimitJpy
  )
    throw new PlanningError('QUOTE_CHANGED', '报价已变化。')
}

function apply(
  tx: Store,
  id: string,
  key: string,
  op: Operation,
  body: unknown,
  target: string,
  cap: Capability,
  now: number,
  providerId: string,
) {
  const at = new Date(now).toISOString()
  const p = project(tx, id)
  if (op === 'revoke' || op === 'reconcile') {
    const { request } = requestRow(tx, id, target)
    if (op === 'revoke') cancel(tx, request, at, 'revoked')
    else {
      const binding = tx
        .select()
        .from(planningBindings)
        .where(eq(planningBindings.quoteId, request.quote.quoteId))
        .get()
      if (binding?.providerId !== providerId)
        throw new PlanningError('PROVIDER_UNAVAILABLE', '请通过原通道核对。', 503)
      if (!binding.instanceId || request.result === 'cancelled')
        throw new PlanningError('READ_ONLY', '没有已派发的请求可供核对。')
      tx.update(planningRequests)
        .set({ checkPending: true })
        .where(eq(planningRequests.id, target))
        .run()
    }
    return { key, projectId: id, requestId: target }
  }
  if (p.archivedAt !== null) throw new PlanningError('ARCHIVED', '项目已归档，仅可查阅。')
  const o = readPlanning(tx, id, cap)
  if (op === 'save' || op === 'confirm') {
    const edit = op === 'save' ? editSchema.parse(body) : null
    requireBasis(edit?.basis ?? planBasisSchema.parse(body), o)
    return revise(tx, o, key, at, edit?.content)
  }
  if (op === 'quote') {
    requireBasis(basisSchema.parse(body), o)
    if (o.missingFields.length)
      throw new PlanningError(
        'INCOMPLETE_PROJECT',
        '请补齐项目资料',
        422,
        o.missingFields.map((path) => ({ path, message: '必填' })),
      )
    const { profile, validUntil } = pricing(cap, now)
    const quote = quoteSchema.parse({
      ...profile,
      projectId: id,
      quoteId: randomUUID(),
      basis: o.basis,
      input: inputSchema.parse({ topic: p.topic, objective: p.objective, scope: p.scope }),
      softLimitJpy: amount(profile),
      budget: o.budget,
      createdAt: at,
      expiresAt: new Date(Math.min(validUntil, now + 300000)).toISOString(),
      riskNotice,
      riskVersion,
    })
    tx.insert(planningQuotes)
      .values({ id: quote.quoteId, projectId: id, state: 'open', snapshot: JSON.stringify(quote) })
      .run()
    tx.insert(planningBindings)
      .values({
        quoteId: quote.quoteId,
        providerId,
        configVersion: quote.mode === 'api_usage' ? quote.configVersion : null,
      })
      .run()
    return quote
  }
  const row = tx
    .select()
    .from(planningQuotes)
    .where(and(eq(planningQuotes.id, target), eq(planningQuotes.projectId, id)))
    .get()
  if (!row) throw new PlanningError('NOT_FOUND', '未找到报价', 404)
  if (row.state !== 'open') throw new PlanningError('QUOTE_USED', '报价已处理，请重新报价。')
  if (op === 'decline') {
    tx.update(planningQuotes).set({ state: 'declined' }).where(eq(planningQuotes.id, target)).run()
    return { key, quoteId: target, decision: 'declined' }
  }
  const binding = tx
    .select()
    .from(planningBindings)
    .where(eq(planningBindings.quoteId, target))
    .get()
  if (binding?.providerId !== providerId)
    throw new PlanningError('QUOTE_CHANGED', '计费通道已变化。')
  const acceptance = acceptanceSchema.parse(body)
  const quote = quoteSchema.parse(JSON.parse(row.snapshot))
  checkQuote(quote, o, cap, now)
  if (o.budget.blockedBy.includes('ACTIVE'))
    throw new PlanningError('ACTIVE_REQUEST', '已有规划请求。')
  const shortage = quote.softLimitJpy - (o.budget.availableJpy ?? 0)
  if (shortage > 0)
    throw new PlanningError('BUDGET_INSUFFICIENT', '余额不足，还差 ' + shortage + ' 日元。')
  if (o.budget.blockedBy.length) throw new PlanningError('BILLING_BLOCKED', '请先核对原请求。')
  const requestId = randomUUID()
  const request = requestSchema.parse({
    requestId,
    quote,
    acceptance,
    decision: 'authorized',
    result: 'reserved',
    billing: 'held',
    usage: null,
    estimateJpy: null,
    heldJpy: quote.softLimitJpy,
    settledJpy: null,
    overrunJpy: null,
    invoice: null,
    resultVersion: null,
    reason: null,
    authorizedAt: at,
    updatedAt: at,
    stop: null,
    events: [{ at, kind: 'authorized', reason: null }],
  })
  tx.update(planningQuotes).set({ state: 'consumed' }).where(eq(planningQuotes.id, target)).run()
  tx.insert(planningRequests)
    .values({
      id: requestId,
      attemptId: randomUUID(),
      quoteId: target,
      projectId: id,
      snapshot: JSON.stringify(request),
    })
    .run()
  return { key, projectId: id, requestId }
}

export function writePlanning(
  tx: Store,
  id: string,
  key: string,
  op: Operation,
  body: unknown,
  target: string,
  cap: Capability,
  now: number,
  providerId: string,
) {
  z.uuid().parse(key)
  // Parse in schema order before fingerprinting, including normalized plan text.
  const schemas = {
    quote: basisSchema,
    save: editSchema,
    confirm: planBasisSchema,
    authorize: acceptanceSchema,
    decline: z.undefined(),
    revoke: z.undefined(),
    reconcile: z.undefined(),
  }
  const parsed = schemas[op].safeParse(body)
  if (!parsed.success) {
    if (op === 'authorize')
      throw new PlanningError('RISK_NOT_ACCEPTED', '请确认可能超支。', 422, [
        { path: 'acceptOverrun', message: '请确认可能超支' },
      ])
    throw parsed.error
  }
  const hash = digest([id, op, target, parsed.data])
  const receipt = tx.select().from(planningReceipts).where(eq(planningReceipts.key, key)).get()
  if (receipt) {
    if (receipt.digest !== hash) throw new PlanningError('KEY_REUSED', '该提交标识已用于其他操作。')
    return receiptSchema.parse(JSON.parse(receipt.response))
  }
  const response = receiptSchema.parse(apply(tx, id, key, op, body, target, cap, now, providerId))
  tx.insert(planningReceipts)
    .values({ projectId: id, key, digest: hash, response: JSON.stringify(response) })
    .run()
  return response
}
