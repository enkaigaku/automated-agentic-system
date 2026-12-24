import { it, expect } from 'vitest'
import { trial, sample } from './trial'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { sessionCache } from '../../packages/agent-runtime/src/sessions'

it.each([true, false])('007 AC-01/02/03 跨连接续研，会话可用 %s', async (keep) => {
  const { db, id, open, start } = await trial()
  let unblock = () => {}
  let n = 0
  const first = researchService(db, {
    ...localResearch,
    search: () =>
      ++n === 1
        ? Promise.resolve([sample])
        : new Promise((resolve) => {
            unblock = () => resolve([sample])
          }),
  })
  first.command(id, start)
  await expect.poll(() => first.read(id).runs[0].calls).toBe(2)
  const next = researchService(
    open(),
    keep ? localResearch : { ...localResearch, sessions: sessionCache() },
  )
  const command = { runId: start.runId, round: 0 }
  next.command(id, { ...command, op: 'pause' })
  const paused = next.read(id).runs[0]
  expect(paused.state).toBe('paused')
  const resume = { ...command, op: 'resume', consent: true }
  next.command(id, resume)
  next.command(id, resume)
  first.command(id, { ...command, op: 'pause' })
  unblock()
  await Promise.all([first.idle(), next.idle()])
  const done = first.read(id).runs[0]
  expect(done).toMatchObject({
    state: 'completed',
    id: start.runId,
    calls: 3,
    round: 1,
    recovery: keep ? 'session' : 'checkpoint',
  })
  expect(done.records).toEqual(paused.records)
  expect(done.tasks.map((t) => t.attempts)).toEqual([1, 2])
})
it('007 AC-03 过期和未授权不得续研', async () => {
  const { db, id, start, plan } = await trial()
  const app = researchService(db, localResearch)
  app.command(id, start)
  const control = { runId: start.runId, round: 0 }
  app.command(id, { ...control, op: 'pause' })
  await app.idle()
  expect(() => app.command(id, { ...control, op: 'resume' })).toThrow()
  const { content } = plan.read(id).versions[0]
  content.questions[0].question = '变更'
  plan.write(id, crypto.randomUUID(), 'save', { basis: plan.read(id).basis, content })
  expect(() => app.command(id, { ...control, op: 'resume', consent: true })).toThrow()
  expect(app.read(id).runs[0].state).toBe('paused')
})

it('007 AC-03 非零费率不能暂停，已受理结果与费用仍入账', async () => {
  const { db, id, start } = await trial()
  const app = researchService(db, { ...localResearch, price: 2 })
  app.command(id, { ...start, price: 2, limit: 4 })
  expect(() => app.command(id, { op: 'pause', round: 0, runId: start.runId })).toThrow(/免费/)
  await app.idle()
  const r = app.read(id).runs[0]
  expect(r).toMatchObject({ calls: 2, spent: 4, state: 'completed' })
  expect(r.records).toHaveLength(1)
})
it('007 AC-03 非零费率中断后拒绝续派，不重复扣减', async () => {
  const { db, id, start } = await trial()
  let now = Date.now()
  const app = researchService(db, { price: 2, search: () => new Promise(() => {}) }, () => now)
  app.command(id, { ...start, price: 2, limit: 4 })
  now += 21000
  expect(() =>
    app.command(id, { op: 'resume', round: 0, consent: true, runId: start.runId }),
  ).toThrow(/免费/)
  expect(app.read(id).runs[0]).toMatchObject({ state: 'interrupted', spent: 2, calls: 1 })
})
it('007 AC-03 跨轮旧页面取消明确拒绝，当前轮仍可取消', async () => {
  const { id, run, start } = await trial()
  run.command(id, start)
  const cmd = { runId: start.runId, round: 0 }
  run.command(id, { ...cmd, op: 'pause' })
  run.command(id, { ...cmd, op: 'resume', consent: true })
  expect(() => run.command(id, { op: 'cancel', runId: start.runId })).toThrow(/刷新/)
  expect(() => run.command(id, { ...cmd, op: 'cancel' })).toThrow(/刷新/)
  run.command(id, { ...cmd, op: 'cancel', round: 1 })
  await run.idle()
  expect(run.read(id).runs[0].state).toBe('cancelled')
})
