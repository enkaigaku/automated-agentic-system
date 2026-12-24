import { z } from 'zod'

const text = z.string().trim().min(1)
const positive = z.int().positive()
const nat = z.int().nonnegative()
const time = z.iso.datetime()
const decimal = z
  .string()
  .max(64)
  .regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/)
const fx = decimal.refine((s) => /[1-9]/.test(s))
const currency = z.enum(['JPY', 'USD'])

export const riskVersion = 'planning-soft-v1'

export const riskNotice =
  '达到软上限时系统会请求停止。已发出的调用仍可能产生费用，最终金额可能超过本次报价和项目预算。'

export const acceptanceSchema = z.strictObject({
  riskVersion: z.literal(riskVersion),
  acceptOverrun: z.literal(true),
})

const task = z.strictObject({ id: text, action: text, method: text, materials: text })
const question = z.strictObject({ id: text, question: text, tasks: z.array(task).min(1) })

export const contentSchema = z
  .strictObject({ questions: z.array(question).min(1) })
  .superRefine(({ questions }, ctx) => {
    const ids = new Set<string>()
    const check = (id: string, path: (string | number)[]) => {
      if (ids.has(id)) ctx.addIssue({ code: 'custom', message: '标识重复', path })
      ids.add(id)
    }
    questions.forEach((q, i) => {
      check(q.id, ['questions', i, 'id'])
      q.tasks.forEach((t, j) => check(t.id, ['questions', i, 'tasks', j, 'id']))
    })
  })

export type Content = z.infer<typeof contentSchema>

const stamp = z.strictObject({ version: positive, revision: positive, confirmed: z.boolean() })

export const planBasisSchema = z.strictObject({ projectVersion: positive, plan: stamp })

export const basisSchema = planBasisSchema.extend({ plan: stamp.nullable() })

export type Basis = z.infer<typeof basisSchema>

export const editSchema = z.strictObject({ basis: planBasisSchema, content: contentSchema })

export const inputSchema = z.strictObject({ topic: text, objective: text, scope: text })

export const planSchema = z.strictObject({
  version: positive,
  revision: positive,
  input: inputSchema,
  projectVersion: positive,
  content: contentSchema,
  source: z.enum(['ai', 'manual']),
  createdAt: time,
  savedAt: time,
  confirmedAt: time.nullable(),
  status: z.enum(['draft', 'confirmed', 'historical', 'outdated', 'archived']),
})

export type Plan = z.infer<typeof planSchema>

const block = z.enum([
  'MISSING_INPUT',
  'ARCHIVED',
  'INSUFFICIENT',
  'ACTIVE',
  'UNKNOWN',
  'ANOMALY',
  'UNAVAILABLE',
])

export const budgetSchema = z
  .strictObject({
    executionJpy: nat.optional(),
    limitJpy: positive.max(999999999).nullable(),
    settledJpy: nat,
    reservedJpy: nat,
    availableJpy: nat.nullable(),
    shortfallJpy: nat,
    blockedBy: z.array(block),
  })
  .refine((b) => {
    const balance = b.limitJpy === null ? null : b.limitJpy - b.settledJpy - b.reservedJpy
    return (
      b.availableJpy === (balance === null ? null : Math.max(0, balance)) &&
      b.shortfallJpy === (balance === null ? 0 : Math.max(0, -balance))
    )
  }, '预算余额或缺口不一致')

export type Budget = z.infer<typeof budgetSchema>

const rate = z.strictObject({
  category: text,
  unitSize: positive,
  quotedUnits: nat,
  unitPrice: decimal,
})

export const profileSchema = z.strictObject({
  model: text,
  configVersion: text,
  mode: z.enum(['invoice', 'subscription', 'api_usage']),
  currency,
  rates: z.array(rate).min(1),
  rateSource: text,
  fxJpyPerUnit: fx,
  fxSource: text,
  fxAsOf: time,
  jpyPerUsd: fx,
})

export type Profile = z.infer<typeof profileSchema>

export const apiCategories = [
  'input',
  'output',
  'cache_read',
  'cache_write_5m',
  'cache_write_1h',
] as const

export const settlementBasis = {
  invoice: 'invoice',
  subscription: 'usage',
  api_usage: 'usage',
} as const satisfies Record<Profile['mode'], 'invoice' | 'usage'>

export function validProfile(p: Profile) {
  const names = new Set(p.rates.map((r) => r.category))
  return (
    names.size === p.rates.length &&
    (p.mode !== 'api_usage' ||
      (p.currency === 'USD' &&
        p.jpyPerUsd === p.fxJpyPerUnit &&
        names.size === apiCategories.length &&
        apiCategories.every((k) => names.has(k)) &&
        p.rates.every((r) => /[1-9]/.test(r.unitPrice))))
  )
}

export const quoteSchema = profileSchema
  .extend({
    projectId: z.uuid(),
    quoteId: z.uuid(),
    basis: basisSchema,
    input: inputSchema,
    softLimitJpy: positive,
    budget: budgetSchema,
    createdAt: time,
    expiresAt: time,
    riskVersion: z.literal(riskVersion),
    riskNotice: z.literal(riskNotice),
  })
  .refine(
    (q) => Date.parse(q.createdAt) < Date.parse(q.expiresAt) && validProfile(q),
    '报价时限或计价类别无效',
  )

export type Quote = z.infer<typeof quoteSchema>

export const usageSchema = z.array(z.strictObject({ category: text, units: nat })).min(1)

export const invoiceSchema = z.strictObject({ currency, amount: decimal })

export const stopCode = z.enum([
  'SOFT_LIMIT',
  'SDK_BUDGET',
  'MONITOR_LOST',
  'BALANCE',
  'TURN_LIMIT',
  'TIMEOUT',
])

export const requestSchema = z
  .strictObject({
    requestId: z.uuid(),
    quote: quoteSchema,
    decision: z.enum(['authorized', 'revoked', 'invalidated']),
    result: z.enum([
      'reserved',
      'dispatching',
      'unknown',
      'succeeded',
      'failed',
      'stale',
      'cancelled',
      'stopped',
    ]),
    billing: z.enum(['held', 'pending', 'settled', 'released', 'anomaly']),
    usage: usageSchema.nullable(),
    estimateJpy: nat.nullable(),
    heldJpy: nat,
    settledJpy: nat.nullable(),
    overrunJpy: nat.nullable(),
    invoice: invoiceSchema.nullable(),
    resultVersion: positive.nullable(),
    reason: text.nullable(),
    authorizedAt: time,
    updatedAt: time,
    events: z.array(z.strictObject({ at: time, kind: text, reason: text.nullable() })),
    acceptance: acceptanceSchema,
    stop: z.strictObject({ reason: stopCode, at: time, estimateJpy: nat.nullable() }).nullable(),
  })
  .refine((r) => {
    if ((r.result === 'succeeded') !== (r.resultVersion !== null)) return false
    if ((r.decision === 'authorized') === (r.result === 'cancelled')) return false
    if (r.invoice && r.invoice.currency !== r.quote.currency) return false
    if (r.settledJpy === null)
      return (
        r.heldJpy === r.quote.softLimitJpy &&
        r.overrunJpy === null &&
        ['held', 'pending', 'anomaly'].includes(r.billing)
      )
    return (
      r.heldJpy === 0 &&
      r.overrunJpy === Math.max(0, r.settledJpy - r.quote.softLimitJpy) &&
      (r.billing === 'anomaly' || r.billing === (r.settledJpy === 0 ? 'released' : 'settled'))
    )
  }, '请求状态与结果或结算金额不符')

export type PlanningRequest = z.infer<typeof requestSchema>

export const overviewSchema = z
  .strictObject({
    projectId: z.uuid(),
    basis: basisSchema,
    missingFields: z.array(z.enum(['objective', 'scope', 'budgetJpy'])),
    budget: budgetSchema,
    availability: z.strictObject({ enabled: z.boolean(), reason: text.nullable() }),
    versions: z.array(planSchema),
    requests: z.array(requestSchema),
  })
  .refine((o) => {
    const current = o.basis.plan
    const latest = o.versions[0]
    if (
      current &&
      (!latest ||
        latest.version !== current.version ||
        latest.revision !== current.revision ||
        Boolean(latest.confirmedAt) !== current.confirmed)
    )
      return false
    const versions = new Set(o.versions.map((v) => v.version))
    return (
      o.requests.every(
        (r) =>
          r.quote.projectId === o.projectId &&
          (r.resultVersion === null || versions.has(r.resultVersion)),
      ) &&
      o.requests.reduce((n, r) => n + r.heldJpy, 0) === o.budget.reservedJpy &&
      o.requests.reduce((n, r) => n + (r.settledJpy ?? 0), 0) + (o.budget.executionJpy ?? 0) ===
        o.budget.settledJpy
    )
  }, '项目、版本或预算与请求记录不符')

export type Overview = z.infer<typeof overviewSchema>

export const planReceipt = z.strictObject({
  key: z.uuid(),
  projectId: z.uuid(),
  version: positive,
  revision: positive,
})

export const requestReceipt = z.strictObject({
  key: z.uuid(),
  projectId: z.uuid(),
  requestId: z.uuid(),
})

export const declineReceipt = z.strictObject({
  key: z.uuid(),
  quoteId: z.uuid(),
  decision: z.literal('declined'),
})

export const receiptSchema = z.union([planReceipt, requestReceipt, declineReceipt, quoteSchema])
