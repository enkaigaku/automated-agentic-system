import { reportSchema } from './report'
import { z } from 'zod'
import { basisSchema, planBasisSchema, planSchema } from './contracts'

const label = z.string().trim().min(1).max(300)
const money = z.int().min(0).max(999999999)
const address = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((s) => {
    const url = new URL(s)
    return !url.username && !url.password
  })

export const sourceSchema = z.strictObject({
  title: label,
  url: address,
  locator: label,
  text: z.string().trim().min(1).max(5000),
  original: address.optional(),
})

export type Source = z.infer<typeof sourceSchema>

export const toolSchema = z.enum(['local', 'learn', 'zh', 'ja', 'en'])

export const startSchema = z.strictObject({
  op: z.literal('start'),
  review: z.literal(true).optional(),
  parallel: z.literal(true).optional(),
  runId: z.uuid(),
  basis: planBasisSchema,
  tool: toolSchema,
  queries: z.array(label).min(1).max(80),
  sources: z.array(sourceSchema).max(30),
  limit: money,
  price: money,
  consent: z.literal(true),
})

export const researchCommand = z.discriminatedUnion('op', [
  startSchema,
  z.strictObject({
    op: z.literal('retry'),
    runId: z.uuid(),
    round: z.int().nonnegative(),
    consent: z.literal(true),
  }),
  z.strictObject({ op: z.literal('revoke'), runId: z.uuid(), round: z.int().nonnegative() }),
  z.strictObject({
    op: z.literal('decide'),
    runId: z.uuid(),
    choice: z.enum(['approve', 'reject', 'withdraw']),
  }),
  z.strictObject({
    op: z.literal('budget'),
    runId: z.uuid(),
    version: z.int().positive(),
    amount: money.positive(),
  }),
  z.strictObject({
    op: z.literal('cancel'),
    runId: z.uuid(),
    round: z.int().nonnegative().default(0),
  }),
  z.strictObject({ op: z.literal('pause'), runId: z.uuid(), round: z.int().nonnegative() }),
  z.strictObject({
    op: z.literal('resume'),
    runId: z.uuid(),
    round: z.int().nonnegative(),
    consent: z.literal(true),
  }),
])

export const resultSchema = z.array(sourceSchema).max(30)

export const researchRun = z.strictObject({
  report: reportSchema.optional(),
  id: z.uuid(),
  projectId: z.uuid(),
  plan: planSchema,
  grant: startSchema,
  round: z.int().nonnegative().default(0),
  recovery: z.enum(['session', 'checkpoint']).optional(),
  decision: z
    .strictObject({ choice: z.enum(['approve', 'reject', 'withdraw', 'expire']), at: z.int() })
    .optional(),
  state: z.enum([
    'pending',
    'declined',
    'withdrawn',
    'expired',
    'revoked',
    'paused',
    'running',
    'completed',
    'cancelled',
    'interrupted',
    'blocked',
    'partial',
  ]),
  reason: z.string(),
  created: z.int(),
  updated: z.int(),
  spent: money,
  calls: z.int().nonnegative(),
  tasks: z.array(
    z.strictObject({
      id: z.string(),
      question: z.string(),
      action: z.string(),
      query: label,
      state: z.enum(['waiting', 'active', 'done', 'failed']),
      attempts: z.int(),
      attempt: z.uuid().nullable(),
      instance: z.uuid().nullable(),
      error: z.string(),
    }),
  ),
  events: z.array(
    z.strictObject({
      id: z.uuid(),
      task: z.string(),
      attempt: z.uuid(),
      instance: z.uuid(),
      kind: z.enum(['permit', 'saved', 'denied', 'error']),
      at: z.int(),
    }),
  ),
  records: z.array(
    sourceSchema.extend({ id: z.uuid(), at: z.int(), task: z.string(), event: z.uuid() }),
  ),
})

export const researchView = z.strictObject({
  name: z.string(),
  archived: z.boolean(),
  basis: basisSchema,
  plan: planSchema.nullable(),
  available: money.nullable(),
  total: money.nullable(),
  changes: z.array(
    z.strictObject({
      id: z.uuid(),
      projectId: z.uuid(),
      version: z.int(),
      prior: money.nullable(),
      amount: money,
      at: z.int(),
    }),
  ),
  planning: z.array(
    z.strictObject({
      id: z.uuid(),
      decision: z.enum(['authorized', 'revoked', 'invalidated']),
      cost: money.nullable(),
      at: z.string(),
      limit: money,
    }),
  ),
  runs: z.array(researchRun),
  unreadable: z.array(z.string()),
})

export type ResearchView = z.infer<typeof researchView>

export type Run = z.infer<typeof researchRun>

export type ResearchProvider = {
  sessions?: {
    save: (project: string, session: string, event: string) => Promise<void>
    restore: (project: string, session: string, event: string) => Promise<boolean>
  }
  price: number
  search: (
    tool: Run['grant']['tool'],
    query: string,
    sources: Source[],
    signal: AbortSignal,
    allowed?: () => boolean,
  ) => Promise<unknown>
}

export class ResearchError extends Error {}

export function taskStatus(run: Run, state: Run['tasks'][number]['state']) {
  if (run.state !== 'running' && state === 'active') return '已停止'
  if (run.state !== 'running' && state === 'waiting') return '未执行'
  return { waiting: '等待', active: '执行中', done: '完成', failed: '失败' }[state]
}
