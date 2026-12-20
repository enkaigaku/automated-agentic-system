import {
  identity,
  type Envelope,
  type Capability,
  type Provider,
  type PlanningSignal,
  type Ticket,
  type Config,
} from '../../packages/planning/src'

export const inputPlan = {
  questions: [
    {
      id: 'population',
      question: '人口占比如何变化？',
      tasks: [
        {
          id: 'table',
          action: '查找两年的人口原表',
          method: '比较年份、年龄和人口分母，排除家庭口径',
          materials: '年龄人口统计',
        },
      ],
    },
    {
      id: 'demand',
      question: '付费意愿如何验证？',
      tasks: [
        {
          id: 'survey',
          action: '核对付费意愿调查',
          method: '缺少直接证据时列入访谈',
          materials: '问卷原文',
        },
      ],
    },
  ],
}

export const acceptance = { riskVersion: 'planning-soft-v1', acceptOverrun: true }

export const profile: Config = {
  model: 'offline-test',
  configVersion: '1',
  mode: 'subscription',
  currency: 'USD',
  rates: [{ category: 'tokens', unitSize: 1000, quotedUnits: 2000, unitPrice: '0.10' }],
  rateSource: '合成',
  fxJpyPerUnit: '150',
  fxSource: '测试',
  fxAsOf: '2026-01-01T00:00:00.000Z',
  jpyPerUsd: '150',
  validUntil: '2099-01-01T00:00:00.000Z',
}

export const measured: PlanningSignal = {
  kind: 'usage',
  usage: [{ category: 'tokens', units: 1200 }],
}

export class SyntheticProvider implements Provider {
  readonly id: string
  constructor(id = 'offline-v1') {
    this.id = id
  }
  patch?: (event: Envelope) => Record<string, unknown>
  calls = 0
  checks = 0
  aborted = false
  config = structuredClone(profile)
  events: PlanningSignal[] = [{ kind: 'result', content: inputPlan }, measured]
  capabilities(): Capability {
    return { enabled: true, config: this.config }
  }
  async *generate(ticket: Ticket, signal: AbortSignal) {
    this.calls++
    signal.addEventListener('abort', () => {
      this.aborted = true
    })
    await Promise.resolve()
    yield* this.stream(ticket)
  }
  async *inspect(ticket: Ticket) {
    this.checks++
    await Promise.resolve()
    yield* this.stream(ticket)
  }
  private *stream(ticket: Ticket) {
    for (const signal of this.events) {
      const event: Envelope = {
        ...identity(ticket),
        occurredAt: '2026-12-01T00:00:00.000Z',
        eventId: crypto.randomUUID(),
        signal,
        proof:
          signal.kind === 'usage' || signal.kind === 'invoice'
            ? {
                final: true,
                records: [{ callId: ticket.attemptId, recordId: signal.kind, ...signal }],
              }
            : undefined,
      }
      yield { ...event, ...this.patch?.(event) }
    }
  }
}

export function billing(currency: 'JPY' | 'USD', price: string, rate = '150'): Config {
  return {
    ...profile,
    mode: 'invoice',
    currency,
    fxJpyPerUnit: currency === 'JPY' ? '1' : rate,
    jpyPerUsd: rate,
    rates: [{ category: 'tokens', unitSize: 1, quotedUnits: 1, unitPrice: price }],
  }
}

export function bill(amount: string, currency: 'JPY' | 'USD' = 'JPY'): PlanningSignal {
  return { kind: 'invoice', invoice: { amount, currency } }
}
