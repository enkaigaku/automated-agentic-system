import { it, expect } from 'vitest'
import { planningService, writeProject } from '../../packages/database/src'
import { requestReceipt, quoteSchema } from '../../packages/planning/src'
import { tempDatabase, create } from '../database'
import { SyntheticProvider, acceptance, inputPlan, measured } from './provider'

const key = () => crypto.randomUUID()
const now = () => Date.UTC(2026, 11, 1)
const usage = (units: number) => ({
  kind: 'usage' as const,
  usage: [{ category: 'tokens', units }],
})
const part = (callId: string, units: number, recordId = callId) => ({
  callId,
  recordId,
  ...usage(units),
})
const proof = (...records: ReturnType<typeof part>[]) => ({ final: true, records })
function setup() {
  const { db, open } = tempDatabase()
  const provider = new SyntheticProvider()
  const app = planningService(db, provider, now)
  function start() {
    const id = writeProject(db, create()).projectId
    const quote = quoteSchema.parse(app.write(id, key(), 'quote', app.read(id).basis))
    const { requestId } = requestReceipt.parse(
      app.write(id, key(), 'authorize', acceptance, quote.quoteId),
    )
    return {
      id,
      requestId,
      run: () => app.run(id, requestId),
      check: () => planningService(open(), provider, now).inspect(id, requestId),
      read: () => app.request(id, requestId),
    }
  }
  return { app, db, provider, start }
}
it('AC-18/19 调用证据不可跨项目复用，多次调用合计只舍入一次', async () => {
  const { provider, start } = setup()
  const original = start(),
    other = start()
  provider.events = [usage(2)]
  provider.patch = () => ({ proof: proof(part('a', 1), part('b', 1)) })
  await original.run()
  expect(original.read().settledJpy).toBe(1)
  await other.run()
  expect(other.read()).toMatchObject({ billing: 'anomaly', heldJpy: 30, settledJpy: null })
  expect(original.read().settledJpy).toBe(1)
})
it('AC-11/18 终局证据按调用去重，重启重放与明确更正', async () => {
  const { provider, start, db } = setup()
  const request = start(),
    acceptedEventId = key(),
    conflictEventId = key()
  provider.events = [measured]
  const a = part('one', 200),
    b = part('two', 1000)
  provider.patch = () => ({ eventId: acceptedEventId, proof: proof(a, b) })
  await request.run()
  const length = request.read().events.length
  await request.check()
  expect(request.read().events).toHaveLength(length)
  provider.patch = () => ({ eventId: acceptedEventId, proof: proof(b, a) })
  await request.check()
  expect(request.read()).toMatchObject({ billing: 'settled', settledJpy: 18 })
  expect(request.read().events).toHaveLength(length)
  provider.patch = () => ({ proof: proof(b, a) })
  await request.check()
  expect(request.read().settledJpy).toBe(18)
  provider.events = [usage(1000)]
  provider.patch = () => ({ eventId: conflictEventId, proof: proof(a, part('two', 800)) })
  await request.check()
  expect(request.read()).toMatchObject({ billing: 'anomaly', settledJpy: 18 })
  const replacement = proof(part('one', 200, 'fix1'), part('two', 800, 'fix2'))
  provider.patch = () => ({
    proof: { ...replacement, replaces: { acceptedEventId, conflictEventId: key() } },
  })
  await request.check()
  expect(request.read()).toMatchObject({ billing: 'anomaly', settledJpy: 18 })
  provider.events = [{ kind: 'result', content: inputPlan }]
  provider.patch = undefined
  await request.check()
  expect(request.read().result).toBe('succeeded')
  provider.events = [usage(1000)]
  const correction = key()
  provider.patch = () => ({
    eventId: correction,
    proof: { ...replacement, replaces: { acceptedEventId, conflictEventId } },
  })
  await request.check()
  await request.check()
  expect(request.read()).toMatchObject({ billing: 'settled', heldJpy: 0, settledJpy: 15 })
  provider.events = [measured]
  provider.patch = () => ({ proof: proof(a, b) })
  await request.check()
  expect(request.read()).toMatchObject({ billing: 'settled', settledJpy: 15 })
  expect(
    db.$client
      .prepare('SELECT count(*) AS n FROM planning_evidence WHERE request_id=?')
      .get(request.requestId),
  ).toEqual({ n: 3 })
  expect(provider.calls).toBe(1)
})
it.each([
  'projectId',
  'requestId',
  'attemptId',
  'instanceId',
  'providerId',
  'schemaVersion',
] as const)('AC-06 事件 %s 不匹配时不能发布或核费', async (field) => {
  const { provider, start } = setup()
  const request = start()
  provider.patch = () => ({ [field]: field === 'schemaVersion' ? 2 : key() })
  await request.run()
  expect(request.read()).toMatchObject({ result: 'unknown', resultVersion: null, heldJpy: 30 })
})
it.each([
  proof(part('a', 1200), part('a', 1200)),
  proof(part('a', 1199)),
  { ...proof(part('a', 1200)), final: false },
  null,
])('AC-19 缺失、重复、非终局与总数不符的凭据不结算 %j', async (proof) => {
  const { provider, start } = setup()
  const request = start()
  provider.events = [measured]
  provider.patch = () => ({ proof })
  await request.run()
  expect(request.read()).toMatchObject({ heldJpy: 30, settledJpy: null })
})
it('AC-19 多次账单精确相加，订阅补充实付不改折算', async () => {
  const { provider, start } = setup()
  const invoice = (amount: string) => ({
    kind: 'invoice' as const,
    invoice: { currency: 'USD' as const, amount },
  })
  for (const mode of ['invoice', 'subscription'] as const) {
    provider.config.mode = mode
    const request = start()
    provider.events = [{ kind: 'result', content: inputPlan }, measured, invoice('0.201')]
    provider.patch = ({ signal }) => ({
      proof:
        signal.kind === 'invoice'
          ? {
              final: true,
              records: ['0.2009', '0.0001'].map((s, i) => ({
                callId: mode + i,
                recordId: 'bill',
                ...invoice(s),
              })),
            }
          : signal.kind === 'usage'
            ? proof(part(mode + 0, 600), part(mode + 1, 600))
            : undefined,
    })
    await request.run()
    expect(request.read()).toMatchObject({
      billing: 'settled',
      settledJpy: mode === 'invoice' ? 31 : 18,
      invoice: { amount: '0.201' },
    })
  }
})

it('AC-06/12 拒绝外来事件时保留脱敏证据，仍可凭原实例核对', async () => {
  const { provider, start } = setup()
  const request = start()
  provider.patch = () => ({ instanceId: key(), unknown: 'private-test-string' })
  await request.run()
  expect(request.read().events.map((x) => x.kind)).toContain('eventRejected')
  expect(JSON.stringify(request.read())).not.toContain('private-test-string')
  provider.patch = undefined
  await request.check()
  expect(request.read()).toMatchObject({ result: 'succeeded', settledJpy: 18 })
})

it('AC-18/19 用量及明细按稳定类别顺序去重，同一事件改量仍须阻断', async () => {
  const { provider, start } = setup()
  provider.config.rates.push({ ...provider.config.rates[0], category: 'Z' })
  const request = start()
  const eventId = key()
  provider.patch = () => ({ eventId })
  const tokens = { category: 'tokens', units: 1000 }
  const extra = { category: 'Z', units: 200 }
  provider.events = [{ kind: 'usage', usage: [tokens, extra] }]
  await request.run()
  const first = request.read()
  provider.events = [{ kind: 'usage', usage: [extra, tokens] }]
  await request.check()
  expect(request.read()).toEqual(first)
  expect(first.usage).toEqual([extra, tokens])
  provider.events = [{ kind: 'usage', usage: [extra, { ...tokens, units: 999 }] }]
  await request.check()
  expect(request.read()).toMatchObject({ billing: 'anomaly', settledJpy: 18 })
})
