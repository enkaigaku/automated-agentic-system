import { taskStatus } from '../../packages/planning/src'
import { it, expect, vi } from 'vitest'
import { trial, sample, key } from './trial'
import { researchService, writeProject } from '../../packages/database/src'
import { localResearch, readPublic } from '../../packages/agent-runtime/src/research'
import { input } from '../database'

it.each(['archive', 'edit'])('003 AC-01 拒绝失效后的在途结果 %s', async (action) => {
  const { db, id, start, run } = await trial()
  run.command(id, start)
  const expectedVersion = start.basis.projectVersion
  if (action === 'archive') {
    writeProject(db, { action: 'archive', target: id, body: { expectedVersion }, key: key() })
  } else
    writeProject(db, {
      action: 'update',
      target: id,
      body: { expectedVersion, fields: { ...input, topic: '新版' } },
      key: key(),
    })
  await run.idle()
  expect(run.read(id).runs[0]).toMatchObject({ state: 'blocked', records: [], calls: 1 })
})
it('003 AC-02 未设预算可进行零价检索，普通文本不误报', async () => {
  const { db, id, start, run, plan } = await trial()
  writeProject(db, {
    action: 'update',
    target: id,
    key: key(),
    body: { expectedVersion: start.basis.projectVersion, fields: { ...input, budgetInput: '' } },
  })
  run.command(id, {
    ...start,
    basis: plan.read(id).basis,
    sources: [{ ...sample, text: '该法律的执行情况' }],
  })
  await run.idle()
  const r = run.read(id).runs[0]
  expect(r.state).toBe('completed')
  expect(r.records).toHaveLength(1)
  expect(r.events.some((e) => e.kind === 'denied')).toBe(false)
})
it('003 AC-02 超时读只投影，中断不重发，保留费用', async () => {
  const { id, db, open, start } = await trial()
  let now = Date.now()
  const provider = { price: 2, search: () => new Promise(() => {}) }
  researchService(db, provider, () => now).command(id, { ...start, limit: 4, price: 2 })
  now += 21000
  const other = open()
  other.$client.pragma('query_only = ON')
  const app = researchService(other, provider, () => now)
  expect(app.read(id).runs[0]).toMatchObject({ state: 'interrupted', spent: 2, calls: 1 })
})
it('003 AC-03 单条损坏可定位，保留其他记录并阻止新增派发', async () => {
  const { id, db, start, run } = await trial()
  run.command(id, start)
  await run.idle()
  run.command(id, { ...start, runId: key() })
  await run.idle()
  expect(() => db.$client.exec('UPDATE research_runs SET spent=-1')).toThrow()
  db.$client.prepare("UPDATE research_runs SET snapshot='bad' WHERE id=?").run(start.runId)
  const view = run.read(id)
  expect(view.runs).toHaveLength(1)
  expect(view).toMatchObject({ unreadable: [start.runId] })
  expect(() => run.command(id, { ...start, runId: key() })).toThrow()
})
it('003 AC-03 公开来源拒绝过大、无效编码、错误或重定向', async () => {
  for (const data of [new Uint8Array([34, 255, 34]), ' '.repeat(524288) + '1'])
    await expect(readPublic(new Response(data))).rejects.toThrow()
  const fake = vi.spyOn(globalThis, 'fetch')
  try {
    for (const res of [Response.json({ error: {} }), Response.redirect('https://example.org/')]) {
      fake.mockResolvedValueOnce(res)
      await expect(
        localResearch.search('en', 'Tokyo', [], new AbortController().signal),
      ).rejects.toThrow()
      expect(fake).toHaveBeenLastCalledWith(
        expect.stringContaining('https://en.wikipedia.org/'),
        expect.objectContaining({ redirect: 'error' }),
      )
    }
  } finally {
    fake.mockRestore()
  }
})

it.each(['corrupt', 'archived'])(
  '003 AC-03 其他记录损坏或归档时仍能停止在途调用 %s',
  async (scenario) => {
    const { db, id, start, run } = await trial()
    run.command(id, start)
    await run.idle()
    const next = key()
    run.command(id, { ...start, runId: next })
    if (scenario === 'corrupt')
      db.$client.prepare("UPDATE research_runs SET snapshot='bad' WHERE id=?").run(start.runId)
    else
      writeProject(db, {
        action: 'archive',
        target: id,
        body: { expectedVersion: start.basis.projectVersion },
        key: key(),
      })
    run.command(id, { op: 'cancel', runId: next })
    await run.idle()
    const stopped = run.read(id).runs.find((r) => r.id === next)
    if (!stopped) throw Error()
    expect(stopped.tasks.map((t) => taskStatus(stopped, t.state))).toEqual(['已停止', '未执行'])
    expect(stopped).toMatchObject({
      state: 'cancelled',
      calls: 1,
      records: [],
    })
    expect(() => run.command(id, { ...start, runId: key() })).toThrow()
  },
)
