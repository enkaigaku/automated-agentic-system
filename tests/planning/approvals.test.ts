import { writeProject } from '../../packages/database/src'
import { it, expect } from 'vitest'
import { key, trial } from './trial'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'

it.each(['approve', 'reject', 'withdraw', 'expire'])(
  '008 AC-01/02 申请只消费一次 %s',
  async (choice) => {
    const { db, id, start } = await trial()
    let now = Date.now()
    const app = researchService(db, localResearch, () => now)
    expect(app.command(id, { ...start, review: true }).runs[0]).toMatchObject({
      state: 'pending',
      calls: 0,
    })
    const decide = {
      op: 'decide',
      runId: start.runId,
      choice: choice === 'expire' ? 'approve' : choice,
    }
    if (choice === 'expire') now += 900000
    app.command(id, decide)
    app.command(id, { ...decide, choice: 'approve' })
    await app.idle()
    const view = app.read(id)
    expect(view.runs[0]).toMatchObject({
      calls: choice === 'approve' ? 2 : 0,
      decision: { choice, at: now },
    })
    expect(view.planning[0]).toMatchObject({ decision: 'authorized', cost: 18 })
  },
)
it('008 AC-03 两窗口调整，审批不能跨项目版本', async () => {
  const { run, open, id, start } = await trial()
  const other = researchService(open(), localResearch)
  run.command(id, { ...start, review: true })
  const cmd = { op: 'budget', runId: key(), version: start.basis.projectVersion, amount: 300 }
  for (const amount of [0, 10, 0.1, 1e9])
    expect(() => run.command(id, { ...cmd, amount })).toThrow()
  run.command(id, cmd)
  expect(other.command(id, cmd)).toMatchObject({
    available: 282,
    changes: [{ prior: 5000, amount: 300 }],
  })
  expect(() => other.command(id, { ...cmd, amount: 301 })).toThrow()
  expect(() => other.command(id, { ...cmd, runId: key() })).toThrow()
  expect(() => other.command(id, { op: 'decide', choice: 'approve', runId: start.runId })).toThrow()
  expect(other.read(id).runs[0].calls).toBe(0)
})

it('008 AC-03 归档后找回已提交的预算回执，不允许新写入', async () => {
  const { db, id, run, open, start } = await trial()
  const cmd = { op: 'budget', amount: 800, version: start.basis.projectVersion, runId: key() }
  const updated = run.command(id, cmd)
  writeProject(db, {
    action: 'archive',
    target: id,
    body: { expectedVersion: updated.basis.projectVersion },
    key: key(),
  })
  const other = researchService(open(), localResearch)
  expect(other.command(id, cmd)).toMatchObject({
    archived: true,
    total: 800,
    changes: [{ id: cmd.runId, amount: 800 }],
  })
  expect(() => other.command(id, { ...cmd, amount: 900 })).toThrow(/标识/)
  expect(() => other.command(id, { ...cmd, runId: key(), amount: 900 })).toThrow(/归档/)
  expect(other.read(id).changes).toHaveLength(1)
})
