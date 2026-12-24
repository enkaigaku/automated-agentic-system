import { expect, it } from 'vitest'
import { trial, sample } from './trial'
import { A, B, C, D } from './sources'
import { researchService, writeProject } from '../../packages/database/src'
import { localResearch } from '../../packages/agent-runtime/src/research'

it.each([3, 6])('010 AC-01/02 同时派发，共享上限 %s', async (limit) => {
  const { id, db, start } = await trial()
  const callbacks: Array<() => void> = []
  const app = researchService(db, {
    price: 3,
    search: () => new Promise((resolve) => callbacks.push(() => resolve([sample]))),
  })
  app.command(id, { ...start, parallel: true, price: 3, limit })
  expect(callbacks).toHaveLength(limit / 3)
  expect(app.read(id).available).toBe(4982 - limit)
  for (const fn of callbacks.reverse()) fn()
  await app.idle()
  const r = app.read(id).runs[0]
  expect(r).toMatchObject({ spent: limit, state: limit === 6 ? 'completed' : 'blocked' })
  expect(r.records).toHaveLength(limit / 3)
  expect(new Set(r.events.map((e) => e.instance)).size).toBe(limit / 3)
})
it('010 AC-03 部分失败只重试失败项，双提交不重试成功项', async () => {
  const { id, db, open, start } = await trial()
  const app = researchService(db, {
    price: 0,
    search: (_t, q) => (q === '意愿' ? Promise.reject(Error()) : Promise.resolve([sample])),
  })
  app.command(id, { ...start, parallel: true })
  await app.idle()
  const prior = app.read(id).runs[0]
  expect(prior.state).toBe('partial')
  expect(prior.report).toBeDefined()
  const resumed = researchService(open(), localResearch)
  const retry = { op: 'retry', runId: start.runId, round: 0, consent: true }
  resumed.command(id, retry)
  resumed.command(id, retry)
  await resumed.idle()
  const r = resumed.read(id).runs[0]
  expect(r).toMatchObject({
    state: 'completed',
    calls: 3,
    tasks: [{ attempts: 1 }, { attempts: 2 }],
  })
  expect(r.records).toEqual(prior.records)
  expect(r.tasks[1].instance).not.toBe(prior.tasks[1].instance)
})
it('010 AC-03 双路暂停后旧结果不污染恢复轮次', async () => {
  const { id, db, open, start } = await trial()
  const callbacks: Array<() => void> = []
  const app = researchService(db, {
    price: 0,
    search: () => new Promise((resolve) => callbacks.push(() => resolve([sample]))),
  })
  app.command(id, { ...start, parallel: true, queries: ['甲地区', '付费'], sources: [A, B, C, D] })
  const next = researchService(open(), localResearch)
  const cmd = { runId: start.runId, round: 0 }
  next.command(id, { ...cmd, op: 'pause' })
  next.command(id, { ...cmd, op: 'resume', consent: true })
  for (const fn of callbacks) fn()
  await Promise.all([app.idle(), next.idle()])
  const run = next.read(id).runs[0]
  expect(run).toMatchObject({ calls: 4, state: 'completed', recovery: 'checkpoint' })
  expect(run.records).toHaveLength(4)
  expect(run.report?.sections[0].analysis[0].text).toContain('增加 2 个百分点')
})

it('010 AC-03 单路写入失败后保留另一路并恢复未完成任务', async () => {
  const { id, db, start } = await trial()
  db.$client.exec(`CREATE TRIGGER interrupt_write BEFORE UPDATE ON research_runs
 WHEN json_extract(NEW.snapshot, '$.tasks[0].state') = 'done'
 BEGIN SELECT RAISE(ABORT, 'synthetic'); END`)
  const app = researchService(db, localResearch)
  app.command(id, { ...start, parallel: true, queries: ['人口', '人口'] })
  await app.idle()
  const stopped = app.read(id).runs[0]
  expect(stopped).toMatchObject({ state: 'interrupted', calls: 2, records: [{ task: 'survey' }] })
  db.$client.exec('DROP TRIGGER interrupt_write')
  app.command(id, { op: 'resume', runId: start.runId, round: 0, consent: true })
  await app.idle()
  expect(app.read(id).runs[0]).toMatchObject({
    state: 'completed',
    calls: 3,
    records: [{ task: 'table' }, { id: stopped.records[0].id }],
  })
})
it('010 AC-03 第十轮之后拒绝重试，原报告与检查点不变', async () => {
  const { db, id, start } = await trial()
  const app = researchService(db, { price: 0, search: () => Promise.reject(Error()) })
  app.command(id, { ...start, parallel: true })
  await app.idle()
  const retry = { op: 'retry', runId: start.runId, consent: true }
  for (let round = 0; round < 10; round++) {
    app.command(id, { ...retry, round })
    await app.idle()
  }
  const before = app.read(id).runs[0]
  expect(before).toMatchObject({ state: 'partial', calls: 22, round: 10 })
  expect(() => app.command(id, { ...retry, round: 10 })).toThrow(/上限/)
  expect(app.read(id).runs[0]).toEqual(before)
})
it('010 AC-02 双路在途归档后不采纳迟到结果', async () => {
  const { db, id, start, run } = await trial()
  run.command(id, { ...start, parallel: true, queries: ['人口', '人口'] })
  writeProject(db, {
    action: 'archive',
    key: crypto.randomUUID(),
    target: id,
    body: { expectedVersion: start.basis.projectVersion },
  })
  await run.idle()
  expect(run.read(id).runs[0]).toMatchObject({ state: 'blocked', calls: 2, records: [] })
})

it('010 AC-02 双路取消拒绝两路迟到结果', async () => {
  const { id, run, start } = await trial()
  run.command(id, { ...start, parallel: true, queries: ['人口', '人口'] })
  run.command(id, { op: 'cancel', runId: start.runId, round: 0 })
  await run.idle()
  const result = run.read(id).runs[0]
  expect(result).toMatchObject({ state: 'cancelled', records: [], calls: 2 })
  expect(result.events.map((e) => e.kind)).toEqual(['permit', 'permit'])
})

it.each([
  [5, 3],
  [7, 6],
])('010 AC-02 固定费率差一日元边界 %i', async (limit, spent) => {
  const { id, db, start } = await trial()
  const app = researchService(db, { ...localResearch, price: 3 })
  app.command(id, { ...start, parallel: true, price: 3, limit })
  await app.idle()
  expect(app.read(id).runs[0]).toMatchObject({
    spent,
    calls: spent / 3,
    state: spent === 3 ? 'blocked' : 'completed',
  })
  expect(app.read(id).available).toBe(4982 - spent)
})

it('010 AC-03 计划变更后拒绝原授权重试', async () => {
  const { id, db, start, plan } = await trial()
  const app = researchService(db, { price: 0, search: () => Promise.reject(Error()) })
  app.command(id, { ...start, parallel: true })
  await app.idle()
  const prior = app.read(id).runs[0]
  expect(prior.state).toBe('partial')
  const { content } = plan.read(id).versions[0]
  content.questions[0].question = '变更后的研究问题'
  plan.write(id, crypto.randomUUID(), 'save', { basis: plan.read(id).basis, content })
  expect(() =>
    app.command(id, { op: 'retry', runId: start.runId, round: 0, consent: true }),
  ).toThrow(/失效/)
  expect(app.read(id).runs[0]).toEqual(prior)
})
