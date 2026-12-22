import { identity, type Provider, type Config, type Envelope } from '@research/planning'

const config: Config = {
  mode: 'api_usage',
  model: 'mock-local',
  configVersion: 'mock-v1',
  currency: 'USD',
  rates: ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'].map(
    (category, i) => ({
      category,
      unitSize: 1000000,
      unitPrice: ['2', '10', '0.10', '2.50', '4'][i],
      quotedUnits: [32000, 60000, 0, 0, 0][i],
    }),
  ),
  rateSource: '本地模拟，费用仅供演练',
  fxSource: '固定模拟汇率',
  fxAsOf: '2026-01-01T00:00:00.000Z',
  fxJpyPerUnit: '150',
  jpyPerUsd: '150',
  validUntil: '2099-01-01T00:00:00.000Z',
}

// Exercise the same permission, ledger and replay paths without a network transport.
export const mockProvider: Provider = {
  id: 'mock-v1',
  capabilities: () => ({ enabled: true, config: structuredClone(config) }),
  async *generate(ticket, signal, forward, complete) {
    await Promise.resolve()
    const call = crypto.randomUUID()
    if (signal.aborted || !complete || !forward(0, call)) return
    complete(
      call,
      'mock-' + call,
      config.rates.map(({ category }, i) => ({ category, units: [851, 1511, 0, 0, 0][i] })),
    )
    yield {
      ...identity(ticket),
      occurredAt: new Date().toISOString(),
      eventId: crypto.randomUUID(),
      signal: {
        kind: 'result',
        content: {
          questions: [
            {
              id: 'q1',
              question: '【模拟】哪些证据可以回答研究问题？',
              tasks: [
                {
                  id: 't1',
                  action: '核对统计口径',
                  method: '按年份、地区和样本范围比对',
                  materials: '两份公开统计表',
                },
              ],
            },
          ],
        },
      },
    } satisfies Envelope
  },
  inspect() {
    return {
      [Symbol.asyncIterator]() {
        return { next: () => Promise.resolve({ done: true, value: undefined }) }
      },
    }
  },
}
