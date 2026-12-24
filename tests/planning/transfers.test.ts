import { reconcileTransfer } from '../../packages/database/src/planning/reconciliation'
import { it, expect } from 'vitest'
import { planningService, writeProject } from '../../packages/database/src'
import {
  identity,
  quoteSchema,
  requestReceipt,
  type Ticket,
  type Provider,
  type PlanningSignal,
  type TransferReceipt,
} from '../../packages/planning/src'
import { create, tempDatabase } from '../database'
import { apiProfile, units } from './api-profile'
import { acceptance, inputPlan } from './provider'

const key = () => crypto.randomUUID()
const now = () => Date.UTC(2026, 11, 1)
function setup(providerId = 'gateway') {
  const { db, open } = tempDatabase()
  const { projectId: id } = writeProject(db, create())
  const provider: Provider = {
    id: providerId,
    capabilities: () => ({ enabled: true, config: apiProfile }),
    generate() {
      throw Error('unexpected')
    },
    inspect() {
      throw Error('unexpected')
    },
  }
  function service() {
    return planningService(db, provider, now)
  }
  const app = service()
  const q = quoteSchema.parse(app.write(id, key(), 'quote', app.read(id).basis))
  const { requestId } = requestReceipt.parse(
    app.write(id, key(), 'authorize', acceptance, q.quoteId),
  )
  const read = () => app.request(id, requestId)
  return {
    provider,
    db,
    app,
    requestId,
    id,
    read,
    run: () => app.run(id, requestId),
    check: () => planningService(open(), provider, now).inspect(id, requestId),
  }
}
const event = (t: Ticket, signal: PlanningSignal) => ({
  ...identity(t),
  signal,
  eventId: key(),
  occurredAt: new Date(now()).toISOString(),
})
const success: PlanningSignal = { kind: 'result', content: inputPlan }
it('002A AC-04/07/08 两次许可、一次预留，终局迟到后原绑定核对', async () => {
  const { provider, app, run, check, read, id, requestId, db } = setup()
  const a = key(),
    b = key()
  let receipt: TransferReceipt | undefined
  let permit: Parameters<Provider['generate']>[2] | undefined
  let original: Ticket | undefined
  const decisions: boolean[] = []
  provider.generate = async function* (ticket, _, forward, complete) {
    original = ticket
    receipt = complete
    permit = forward
    decisions.push(forward(0, a))
    complete?.(a, 'msg_a', units(1001, 0))
    decisions.push(forward(16, b))
    yield await Promise.resolve(event(ticket, success))
  }
  await Promise.all([run(), run()])
  expect(decisions).toEqual([true, true])
  expect(read()).toMatchObject({ result: 'succeeded', billing: 'pending', heldJpy: 61 })
  expect(permit?.(1, key())).toBe(false)
  const invoice = {
    kind: 'invoice' as const,
    invoice: { currency: 'USD' as const, amount: '0.18' },
  }
  const bill = {
    ...event(original!, invoice),
    proof: {
      final: true,
      records: [a, b].map((callId) => ({
        callId,
        recordId: key(),
        kind: 'invoice',
        invoice: { currency: 'USD', amount: '0.09' },
      })),
    },
  }
  provider.inspect = async function* () {
    yield await Promise.resolve(bill)
  }
  provider.capabilities = () => ({ enabled: false, reason: '已停用' })
  await check()
  expect(read()).toMatchObject({ invoice: { amount: '0.18' }, settledJpy: null, heldJpy: 61 })
  receipt?.(b, 'msg_b', units(1005, 2))
  await check()
  await check()
  expect(read()).toMatchObject({ settledJpy: 31, billing: 'settled', heldJpy: 0 })
  expect(app.read(id).versions).toHaveLength(1)
  expect(
    db.$client
      .prepare('select count(*) n from planning_transfers where request_id=?')
      .get(requestId),
  ).toEqual({ n: 2 })
  receipt?.(b, 'msg_b', units(1006, 2))
  expect(read()).toMatchObject({ settledJpy: 31, billing: 'anomaly' })
})
it('002A AC-05 命中阈值拒绝重试，仍接收在途费用', async () => {
  const { provider, run, read } = setup()
  const results: boolean[] = []
  provider.generate = async function* (t, _, forward, complete) {
    const a = key()
    results.push(forward(0, a), forward(61), forward(0, key()))
    complete?.(a, 'msg_limit', units(4401, 0))
    yield await Promise.resolve(event(t, success))
  }
  await run()
  expect(results).toEqual([true, false, false])
  expect(read()).toMatchObject({
    result: 'stopped',
    stop: { reason: 'SOFT_LIMIT' },
    settledJpy: 67,
    overrunJpy: 6,
  })
})
it('002A AC-07 同一许可不可重用，漏记的转发不得凭 final 或 NOT_SENT 解锁', async () => {
  const { provider, run, read } = setup()
  const outcomes: boolean[] = []
  provider.generate = async function* (t, _, forward, complete) {
    const a = key()
    outcomes.push(forward(0, a))
    complete?.(a, 'msg_first', units(1, 0))
    outcomes.push(forward(1, key()), forward(1, a))
    const signal = { kind: 'usage' as const, usage: units(1, 0) }
    yield await Promise.resolve({
      ...event(t, signal),
      proof: { final: true, records: [{ ...signal, callId: a, recordId: key() }] },
    })
    yield event(t, { kind: 'failed', reason: 'NOT_SENT' })
  }
  await run()
  expect(outcomes).toEqual([true, true, false])
  expect(read()).toMatchObject({ heldJpy: 61, settledJpy: null })
})

it('002A AC-07/08 账单更正只改展示，用量更正只替换原扣款', async () => {
  const { db, provider, run, read, check } = setup()
  const callId = key()
  provider.generate = async function* (t, _, forward, complete) {
    if (!forward(0, callId)) return
    complete?.(callId, 'msg_correct', units(2006, 2))
    yield await Promise.resolve(event(t, success))
  }
  await run()
  expect(read().settledJpy).toBe(31)
  const original: unknown = db.$client
    .prepare('select usage_event_id from planning_bindings')
    .pluck()
    .get()
  if (typeof original !== 'string') throw Error('缺少用量终局')
  async function report(
    signal: PlanningSignal,
    replaces?: { acceptedEventId: string; conflictEventId: string },
  ) {
    const eventId = key(),
      recordId = key()
    provider.inspect = async function* (ticket) {
      yield await Promise.resolve({
        ...event(ticket, signal),
        eventId,
        proof: { final: true, records: [{ ...signal, callId, recordId }], replaces },
      })
    }
    await check()
    await check()
    return eventId
  }
  const invoice = (amount: string): PlanningSignal => ({
    kind: 'invoice',
    invoice: { currency: 'USD', amount },
  })
  const first = await report(invoice('0.18'))
  expect(read()).toMatchObject({ billing: 'settled', settledJpy: 31, invoice: { amount: '0.18' } })
  const other = await report(invoice('0.17'))
  expect(read().billing).toBe('anomaly')
  await report(invoice('0.16'), { acceptedEventId: first, conflictEventId: other })
  expect(read()).toMatchObject({ billing: 'settled', settledJpy: 31, invoice: { amount: '0.16' } })
  const changed = await report({ kind: 'usage', usage: units(1100, 0) })
  expect(read().billing).toBe('anomaly')
  await report(
    { kind: 'usage', usage: units(1000, 0) },
    { acceptedEventId: original, conflictEventId: changed },
  )
  expect(read()).toMatchObject({
    billing: 'settled',
    settledJpy: 15,
    invoice: { amount: '0.16' },
    heldJpy: 0,
  })
})
it('002A AC-03/07 换版后原授权不可转发，零出站才能释放', async () => {
  const { provider, run, read } = setup()
  const results: boolean[] = []
  provider.generate = async function* (ticket, _, forward) {
    provider.capabilities = () => ({
      enabled: true,
      config: { ...apiProfile, configVersion: 'rotated' },
    })
    results.push(forward(0, key()))
    yield await Promise.resolve(event(ticket, { kind: 'failed', reason: 'NOT_SENT' }))
  }
  await run()
  expect(results).toEqual([false])
  expect(read()).toMatchObject({ heldJpy: 0, settledJpy: 0, result: 'stopped' })
})

it('002A AC-07 封存事务崩溃，重开只读核对补结算，不重发不升版', async () => {
  const { db, provider, run, read, check, app, id } = setup()
  let count = 0
  provider.generate = async function* (t, _, forward, complete) {
    count++
    const call = key()
    if (!forward(0, call)) return
    complete?.(call, 'msg_recover', units(2006, 2))
    yield await Promise.resolve(event(t, success))
  }
  db.$client.exec(
    "CREATE TEMP TRIGGER fail_seal BEFORE UPDATE OF closed_at ON planning_bindings BEGIN SELECT RAISE(ABORT,'seal failed'); END",
  )
  await expect(run()).rejects.toThrow()
  expect(read()).toMatchObject({ result: 'succeeded', heldJpy: 61, settledJpy: null })
  provider.capabilities = () => ({ enabled: false, reason: '停用' })
  await check()
  await check()
  expect(read()).toMatchObject({ result: 'succeeded', heldJpy: 0, settledJpy: 31 })
  expect(app.read(id).versions).toHaveLength(1)
  expect(count).toBe(1)
})

it.each([
  'CONNECT_REFUSED',
  'DNS_FAILED',
  'NETWORK_UNKNOWN',
  'HTTP_ERROR',
  'INVALID_RESPONSE',
] as const)('AC-L2 %s 按凭据核对而不重发', async (issue) => {
  const { provider, run, read, check } = setup()
  const callId = key()
  provider.generate = async function* (t, _, forward) {
    expect(forward(0, callId)).toBe(true)
    expect(forward(null, undefined, { callId, issue })).toBe(false)
    yield await Promise.resolve(event(t, { kind: 'failed', reason: 'INTERRUPTED' }))
  }
  provider.inspect = async function* () {
    await Promise.resolve()
    yield* []
  }
  await run()
  const neverSent = issue === 'CONNECT_REFUSED' || issue === 'DNS_FAILED'
  expect(read()).toMatchObject({
    result: 'stopped',
    usage: null,
    billing: neverSent ? 'released' : 'pending',
    heldJpy: neverSent ? 0 : 61,
  })
  expect(read().events.some((e) => e.reason === issue)).toBe(true)
  const before = read()
  await check()
  expect(read()).toEqual(before)
})
it('AC-L2 第二次未连通仍结算第一笔，迟到矛盾阻断新授权', async () => {
  const { provider, run, read } = setup()
  const a = key(),
    b = key()
  let late: TransferReceipt | undefined
  provider.generate = async function* (t, _, forward, complete) {
    late = complete
    expect(forward(0, a)).toBe(true)
    complete?.(a, 'msg_1', units(1001, 0))
    expect(forward(16, b)).toBe(true)
    expect(forward(null, undefined, { callId: b, issue: 'CONNECT_REFUSED' })).toBe(false)
    yield await Promise.resolve(event(t, { kind: 'failed', reason: 'INTERRUPTED' }))
  }
  await run()
  expect(read()).toMatchObject({ result: 'stopped', settledJpy: 16, billing: 'settled' })
  late?.(b, 'msg_2', units(2, 0))
  expect(read().billing).toBe('anomaly')
})

it.each(['not-sent', 'usage'] as const)(
  'AC-L3 离线核对 %s 校验原调用、时间、来源，重放只生效一次',
  async (kind) => {
    const { db, provider, run, read, requestId } = setup('anthropic-api-v1')
    const callId = key()
    provider.generate = async function* (t, _, forward) {
      forward(0, callId)
      forward(null)
      yield await Promise.resolve(event(t, { kind: 'failed', reason: 'INTERRUPTED' }))
    }
    await run()
    const at = now() + 120000
    const base = {
      requestId,
      callId,
      configVersion: apiProfile.configVersion,
      evidenceSha256: 'a'.repeat(64),
      confirmedAt: new Date(at).toISOString(),
      source: 'provider-log',
    }
    const report = {
      ...base,
      kind,
      ...(kind === 'usage' ? { upstreamId: 'msg_verified', usage: units(1001, 0) } : {}),
    }
    const apply = (raw: unknown) => reconcileTransfer(db, raw, at)
    for (const change of [
      { callId: key() },
      { configVersion: 'other' },
      { evidenceSha256: '' },
      { source: 'estimate' },
      { confirmedAt: new Date(now()).toISOString() },
      { kind: 'usage', upstreamId: 'msg_short', usage: units(1, 0).slice(1) },
    ])
      expect(() => apply({ ...report, ...change })).toThrow()
    expect(read().heldJpy).toBe(61)
    apply(report)
    const after = read()
    expect(after).toMatchObject({
      result: 'stopped',
      heldJpy: 0,
      settledJpy: kind === 'usage' ? 16 : 0,
    })
    apply(report)
    expect(() => apply({ ...report, evidenceSha256: 'b'.repeat(64) })).toThrow()
    expect(() => apply({ ...report, source: 'host-trace' })).toThrow()
    expect(read()).toEqual(after)
  },
)
