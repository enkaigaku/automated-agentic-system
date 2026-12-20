import { z } from 'zod'
import {
  PlanningError,
  requestSchema,
  overviewSchema,
  requestReceipt,
  declineReceipt,
  planReceipt,
  quoteSchema,
  cost,
} from '@research/planning'
import type { Command } from './pending'

const base = (id: string) => '/api/projects/' + z.uuid().parse(id) + '/planning'
const failure = z.strictObject({
  code: z.string(),
  message: z.string().trim().min(1),
  fields: z
    .array(z.strictObject({ path: z.string().min(1), message: z.string().min(1) }))
    .min(1)
    .optional(),
})
const codes: Record<number, string[]> = {
  400: ['BAD_REQUEST'],
  404: ['NOT_FOUND'],
  409: [
    'KEY_REUSED',
    'STALE_BASIS',
    'ARCHIVED',
    'QUOTE_EXPIRED',
    'QUOTE_CHANGED',
    'QUOTE_USED',
    'ACTIVE_REQUEST',
    'BUDGET_INSUFFICIENT',
    'BILLING_BLOCKED',
    'ALREADY_DISPATCHED',
    'READ_ONLY',
  ],
  422: ['INVALID_FIELDS', 'INCOMPLETE_PROJECT', 'RISK_NOT_ACCEPTED'],
  503: ['READ_FAILED', 'PROVIDER_UNAVAILABLE', 'WRITE_FAILED', 'RESULT_UNKNOWN'],
}
async function parse<T>(
  url: string,
  status: number,
  decode: (value: unknown) => T,
  init?: RequestInit,
) {
  try {
    const response = await fetch(url, { ...init, cache: 'no-store' })
    const raw: unknown = await response.json()
    if (response.status === status) return decode(raw)
    const error = failure.parse(raw)
    if (
      !codes[response.status]?.includes(error.code) ||
      (response.status === 422) !== !!error.fields
    )
      throw Error()
    throw new PlanningError(error.code, error.message, response.status, error.fields)
  } catch (error) {
    if (error instanceof PlanningError) throw error
    if (init) throw new PlanningError('RESULT_UNKNOWN', '提交结果未知，请先核对原请求。', 503)
    throw new PlanningError('READ_FAILED', '暂时无法读取规划，请重试。', 503)
  }
}

export function read(id: string) {
  return parse(base(id), 200, (raw) => {
    const o = overviewSchema.parse(raw)
    if (o.projectId !== id) throw Error()
    return o
  })
}

export function readRequest(id: string, target: string) {
  return parse(base(id) + '/requests/' + z.uuid().parse(target), 200, (raw) => {
    const r = requestSchema.parse(raw)
    if (r.quote.projectId !== id || r.requestId !== target) throw Error()
    return r
  })
}

function route(c: Command) {
  switch (c.op) {
    case 'quote':
      return '/quotes'
    case 'authorize':
      return '/quotes/' + c.quote.quoteId + '/authorize'
    case 'decline':
      return '/quotes/' + c.target + '/decline'
    case 'save':
    case 'confirm':
      return '/versions/' + c.op
    case 'revoke':
    case 'reconcile':
      return '/requests/' + c.target + '/' + c.op
  }
}

export function send(c: Command) {
  const init: RequestInit = {
    method: 'POST',
    headers: {
      'Idempotency-Key': c.key,
      ...('body' in c ? { 'Content-Type': 'application/json' } : {}),
    },
    body: 'body' in c ? JSON.stringify(c.body) : undefined,
  }
  const status = c.op === 'quote' ? 201 : c.op === 'authorize' || c.op === 'reconcile' ? 202 : 200
  return parse(
    base(c.id) + route(c),
    status,
    (raw) => {
      if (c.op === 'quote') {
        const quote = quoteSchema.parse(raw)
        if (
          quote.projectId !== c.id ||
          JSON.stringify(quote.basis) !== JSON.stringify(c.body) ||
          cost(quote) !== quote.softLimitJpy
        )
          throw Error()
        return quote
      }
      if (c.op === 'decline') {
        const receipt = declineReceipt.parse(raw)
        if (receipt.key !== c.key || receipt.quoteId !== c.target) throw Error()
        return receipt
      }
      if (c.op === 'save' || c.op === 'confirm') {
        const receipt = planReceipt.parse(raw)
        const { version, revision, confirmed } = c.op === 'save' ? c.body.basis.plan : c.body.plan
        const next =
          c.op === 'save' && confirmed && receipt.version === version + 1 && receipt.revision === 1
        const same =
          receipt.version === version &&
          (c.op === 'confirm'
            ? receipt.revision === revision + Number(!confirmed)
            : receipt.revision === revision || (!confirmed && receipt.revision === revision + 1))
        if (receipt.key !== c.key || receipt.projectId !== c.id || !(next || same)) throw Error()
        return receipt
      }
      const receipt = requestReceipt.parse(raw)
      if (
        receipt.key !== c.key ||
        receipt.projectId !== c.id ||
        (c.op !== 'authorize' && receipt.requestId !== c.target)
      )
        throw Error()
      return receipt
    },
    init,
  )
}
