import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { createPlanningWorker } from '../../apps/web/src/server/planning-worker.server'
import { tempDatabase, create } from '../database'
import { SyntheticProvider, acceptance, inputPlan, measured, bill, billing } from './provider'

const now = () => Date.UTC(2026, 11, 1)
function setup() {
  const { db, open, dir } = tempDatabase()
  const provider = new SyntheticProvider()
  const app = planningService(db, provider, now)
  const id = writeProject(db, create()).projectId
  const quote = quoteSchema.parse(app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis))
  const key = crypto.randomUUID()
  const authorize = () =>
    requestReceipt.parse(app.write(id, key, 'authorize', acceptance, quote.quoteId))
  const worker = (clock = now) => createPlanningWorker(open(), provider, clock)
  return { db, provider, app, id, quote, key, worker, authorize, dir }
}

it('AC-11 两个恢复者竞争，崩溃后只读核对原调用，不自动重启生成', async () => {
  const { db, provider, authorize, id, worker } = setup()
  const { requestId } = authorize()
  db.$client.close()
  provider.events = [{ kind: 'unknown' }]
  const a = worker(),
    b = worker()
  await Promise.all([a.recover(), b.recover()])
  expect(provider.calls).toBe(1)
  expect(a.request(id, requestId).heldJpy).toBe(30)
  provider.events = [{ kind: 'result', content: inputPlan }, measured]
  const restarted = worker()
  await restarted.recover()
  await restarted.recover()
  expect(provider.calls).toBe(1)
  expect(restarted.read(id).versions).toHaveLength(1)
  expect(restarted.read(id).budget.settledJpy).toBe(18)
})
it('AC-03 启动检查待派发授权的有效期，失效只释放', async () => {
  const { worker, authorize, id, provider } = setup()
  const { requestId } = authorize()
  const reopened = worker(() => now() + 300000)
  await reopened.recover()
  expect(provider.calls).toBe(0)
  expect(reopened.request(id, requestId)).toMatchObject({ result: 'cancelled', heldJpy: 0 })
})
it('AC-11/12 提交后调度，只核对费用未明的原请求，重放同键不重复执行', async () => {
  const { worker, id, key, quote, provider } = setup()
  provider.events = [{ kind: 'result', content: inputPlan }]
  const w = worker()
  const submit = () =>
    requestReceipt.parse(w.write(id, key, 'authorize', acceptance, quote.quoteId))
  const receipt = submit()
  expect(submit()).toEqual(receipt)
  await w.idle()
  expect(w.request(id, receipt.requestId)).toMatchObject({
    result: 'succeeded',
    billing: 'pending',
  })
  provider.events = [measured]
  const checkKey = crypto.randomUUID()
  const inspect = () => w.write(id, checkKey, 'reconcile', undefined, receipt.requestId)
  inspect()
  await w.idle()
  inspect()
  await w.idle()
  expect(w.read(id).budget.settledJpy).toBe(18)
  expect(provider.calls).toBe(1)
  expect(provider.checks).toBe(1)
})
it('AC-11 关闭后保留未领取的预留，下次恢复才派发', async () => {
  const { worker, id, key, quote, provider } = setup()
  const w = worker()
  w.write(id, key, 'authorize', acceptance, quote.quoteId)
  await w.close()
  expect(provider.calls).toBe(0)
  expect(w.read(id).budget.reservedJpy).toBe(30)
  await worker().recover()
  expect(provider.calls).toBe(1)
})

it('AC-11/23 关闭在途任务后保持待核对，迟到结果不升版，重启核费', async () => {
  const { worker, authorize, id, provider } = setup()
  const { requestId } = authorize()
  let ready!: () => void
  const started = new Promise<void>((resolve) => {
    ready = resolve
  })
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  const real = provider.generate.bind(provider)
  provider.generate = async function* (ticket, signal) {
    for await (const event of real(ticket, signal)) {
      ready()
      await delayed
      yield event
    }
  }
  const first = worker()
  const waiting = first.recover()
  await started
  await first.close()
  await waiting
  expect(provider.aborted).toBe(true)
  expect(first.request(id, requestId)).toMatchObject({
    result: 'unknown',
    heldJpy: 30,
    stop: { reason: 'MONITOR_LOST' },
  })
  release()
  const recovered = worker()
  await recovered.recover()
  expect(recovered.read(id).versions).toHaveLength(0)
  expect(recovered.request(id, requestId)).toMatchObject({ result: 'stopped', settledJpy: 18 })
  expect(provider.calls).toBe(1)
})

it('原计费通道不匹配时核对立即失败，不产生无法消费的队列项', async () => {
  const { db, app, id, authorize } = setup()
  const { requestId } = authorize()
  await app.run(id, requestId)
  const wrong = planningService(db, new SyntheticProvider('other'), now)
  expect(() => wrong.write(id, crypto.randomUUID(), 'reconcile', undefined, requestId)).toThrow(
    /原通道/,
  )
  expect(app.pending(false)).toEqual([])
})

it('AC-11 子进程领取后退出，恢复仅核对原请求', async () => {
  const { dir, authorize, id, provider, worker, app } = setup()
  const { requestId } = authorize()
  const child = spawnSync(
    process.execPath,
    ['--experimental-transform-types', join(import.meta.dirname, 'exit-after-claim.mjs'), dir],
    { env: {}, encoding: 'utf8', timeout: 10000 },
  )
  expect(child.status, child.stderr).toBe(73)
  expect(app.request(id, requestId)).toMatchObject({ result: 'dispatching', heldJpy: 30 })
  provider.events = []
  const fresh = worker(() => now() + 90_000)
  await fresh.recover()
  expect(app.request(id, requestId)).toMatchObject({ result: 'unknown', heldJpy: 30 })
  provider.events = [{ kind: 'result', content: inputPlan }, measured]
  await fresh.recover()
  expect(provider.calls).toBe(0)
  expect(provider.checks).toBe(2)
  expect(fresh.read(id).versions).toHaveLength(1)
  expect(fresh.read(id).budget.settledJpy).toBe(18)
}, 15000)

it('一个项目等待上游时，另一个项目可完成独立授权和生成', async () => {
  const { db, provider, worker, id, quote } = setup()
  const w = worker()
  function gate() {
    let resolve!: () => void
    const promise = new Promise<void>((ready) => {
      resolve = ready
    })
    return { promise, resolve }
  }
  const first = gate()
  const release = gate()
  const generate = provider.generate.bind(provider)
  provider.generate = async function* (ticket, signal) {
    if (ticket.quote.projectId === id) {
      first.resolve()
      await release.promise
    }
    yield* generate(ticket, signal)
  }
  try {
    w.write(id, crypto.randomUUID(), 'authorize', acceptance, quote.quoteId)
    await first.promise
    const second = writeProject(db, create()).projectId
    const next = quoteSchema.parse(
      w.write(second, crypto.randomUUID(), 'quote', w.read(second).basis),
    )
    w.write(second, crypto.randomUUID(), 'authorize', acceptance, next.quoteId)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(w.read(second).versions).toHaveLength(1)
    expect(w.read(id).versions).toHaveLength(0)
  } finally {
    release.resolve()
    await w.idle()
    await w.close()
  }
  expect(provider.calls).toBe(2)
})

it('AC-11/18 另一连接未查到终局不能中断仍在执行的查询', async () => {
  const { db, id, provider, worker, authorize } = setup()
  const { requestId } = authorize()
  const observer = worker()
  const original = provider.generate.bind(provider)
  const phases: string[] = []
  const owner = planningService(
    db,
    {
      id: provider.id,
      capabilities: () => provider.capabilities(),
      inspect: provider.inspect.bind(provider),
      async *generate(ticket, signal, forward) {
        if (!forward(0)) return
        provider.events = []
        await observer.recover()
        phases.push(observer.request(id, requestId).result)
        if (!forward(10)) return
        provider.events = [{ kind: 'result', content: inputPlan }, measured]
        yield* original(ticket, signal)
      },
    },
    now,
  )
  await owner.run(id, requestId)
  expect(phases).toEqual(['dispatching'])
  expect(provider.calls).toBe(1)
  expect(provider.checks).toBe(1)
  expect(owner.request(id, requestId)).toMatchObject({ result: 'succeeded', settledJpy: 18 })
})

it('AC-16/17/18 61 日元预留，先到 31 日元结算，重启后才有结果，冲突不重复入账', async () => {
  const { id, provider, app, worker } = setup()
  provider.config = billing('USD', '0.401')
  const quote = () =>
    quoteSchema.parse(app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis))
  const accept = (quoteId: string) =>
    requestReceipt.parse(app.write(id, crypto.randomUUID(), 'authorize', acceptance, quoteId))
  const q = quote()
  expect(q.softLimitJpy).toBe(61)
  const revoked = accept(q.quoteId)
  app.write(id, crypto.randomUUID(), 'revoke', undefined, revoked.requestId)
  await app.run(id, revoked.requestId)
  expect(provider.calls).toBe(0)
  expect(app.read(id).budget.reservedJpy).toBe(0)
  const expired = quote()
  expect(() =>
    worker(() => Date.parse(expired.expiresAt)).write(
      id,
      crypto.randomUUID(),
      'authorize',
      acceptance,
      expired.quoteId,
    ),
  ).toThrow(/过期/)
  expect(app.read(id).budget.reservedJpy).toBe(0)
  const { requestId } = accept(quote().quoteId)
  const paid = bill('0.201', 'USD')
  provider.events = [paid]
  await app.run(id, requestId)
  expect(() => app.write(id, crypto.randomUUID(), 'revoke', undefined, requestId)).toThrow(
    /可能产生费用/,
  )
  expect(app.request(id, requestId)).toMatchObject({
    heldJpy: 0,
    result: 'unknown',
    settledJpy: 31,
  })
  expect(() => accept(quote().quoteId)).toThrow(/已有规划请求/)
  provider.config = billing('USD', '0.401', '160')
  provider.events = [paid, paid, { kind: 'result', content: inputPlan }]
  const restarted = worker()
  await restarted.recover()
  await restarted.recover()
  expect(restarted.read(id).versions).toHaveLength(1)
  provider.events = [bill('0.30', 'USD')]
  restarted.write(id, crypto.randomUUID(), 'reconcile', undefined, requestId)
  await restarted.idle()
  expect(restarted.request(id, requestId)).toMatchObject({
    billing: 'anomaly',
    settledJpy: 31,
    invoice: { amount: '0.201' },
  })
  expect(restarted.read(id).budget.settledJpy).toBe(31)
  expect(() => accept(quote().quoteId)).toThrow(/核对/)
  expect(provider.calls).toBe(1)
})

it('AC-12 调用异常后保留待核对，日志和公开事件不带凭证或原文', async () => {
  const { id, provider, worker, authorize, quote } = setup()
  const { requestId } = authorize()
  const secret = 'SYNTHETIC_PRIVATE_TOKEN'
  const exception = secret + ' ' + quote.input.topic
  const original = provider.generate.bind(provider)
  provider.generate = async function* (ticket, signal) {
    for await (const event of original(ticket, signal)) {
      yield event
      throw Error(exception)
    }
  }
  provider.events = [{ kind: 'progress', estimateJpy: 5 }]
  const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
  try {
    const w = worker()
    await w.recover()
    const r = w.request(id, requestId)
    expect(r).toMatchObject({ result: 'unknown', heldJpy: 30, estimateJpy: 5 })
    const exposed = JSON.stringify([
      r.events,
      r.reason,
      logs.map((log) => log.mock.calls.map((args) => args.map(String))),
    ])
    expect(exposed).not.toContain(secret)
    expect(exposed).not.toContain(quote.input.topic)
    expect(provider.calls).toBe(1)
  } finally {
    for (const log of logs) log.mockRestore()
  }
})
