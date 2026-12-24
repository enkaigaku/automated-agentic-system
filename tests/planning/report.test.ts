import { it, expect, vi } from 'vitest'
import { buildReport, reportSchema } from '../../packages/planning/src/report'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { trial, key } from './trial'
import { A, B, C, D } from './sources'
import { inputPlan } from './provider'

it.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
])('006/010 AC-01 至 03 完整样例 %s 并行 %s', async (full, parallel) => {
  const { run, id, start, open, plan } = await trial()
  const content = structuredClone(inputPlan)
  content.questions[0].question = '独居老人占老年人口的比例如何变化？'
  plan.write(id, key(), 'save', { basis: plan.read(id).basis, content })
  plan.write(id, key(), 'confirm', plan.read(id).basis)
  run.command(id, {
    ...start,
    parallel: parallel || undefined,
    basis: plan.read(id).basis,
    queries: ['甲地区', '付费'],
    sources: full ? [A, B, C, D] : [A, B],
  })
  await run.idle()
  const r = run.read(id).runs[0],
    report = buildReport(r)
  expect(report.planVersion).toBe(2)
  expect(report.sections.map((s) => s.question)).toEqual(content.questions.map((q) => q.question))
  expect(report.sections[1].gaps.join('')).toContain('付费意愿')
  const trend = report.sections[0]
  expect(trend.facts.map((f) => f.text)).toEqual((full ? [A, B, C] : [A, B]).map((x) => x.text))
  expect(trend.gaps.join('')).toContain('分母')
  for (const f of trend.facts) expect(r.records.find((x) => x.id === f.refs[0])?.text).toBe(f.text)
  if (full) {
    expect(trend.analysis[0].text).toContain('增加 2 个百分点')
    expect(trend.analysis[0].refs.map((ref) => r.records.find((x) => x.id === ref)?.url)).toEqual([
      A.url,
      C.url,
    ])
  } else {
    expect(trend.analysis).toHaveLength(0)
    expect(trend.gaps.join('')).toContain('待核实')
  }
  const saved = researchService(open(), localResearch).read(id).runs[0].report
  expect(saved).toEqual(report)
})

it('006 AC-02 写作异常不回滚取消和已受理费用', async () => {
  const { db, id, start } = await trial()
  const app = researchService(db, { ...localResearch, price: 2 })
  app.command(id, { ...start, limit: 4, price: 2 })
  const fault = vi.spyOn(reportSchema, 'parse').mockImplementationOnce(() => {
    throw Error('synthetic')
  })
  try {
    app.command(id, { op: 'cancel', runId: start.runId })
  } finally {
    fault.mockRestore()
  }
  await app.idle()
  const r = app.read(id).runs[0]
  expect(r).toMatchObject({ state: 'cancelled', spent: 2, calls: 1 })
  expect(r.report).toBeUndefined()
  expect(buildReport(r).sections.length).toBe(r.plan.content.questions.length)
})
it('006 AC-02 只读超时不落库，下一次命令持久化阶段报告', async () => {
  const { db, id, start, open } = await trial()
  let now = Date.now()
  const app = researchService(db, { price: 0, search: () => new Promise(() => {}) }, () => now)
  app.command(id, start)
  now += 21000
  const other = researchService(open(), localResearch, () => now)
  const view = other.read(id).runs[0]
  expect(view.state).toBe('interrupted')
  expect(view.report).toBeUndefined()
  const computed = buildReport(view)
  other.command(id, { ...start, runId: key() })
  await other.idle()
  expect(other.read(id).runs.find((x) => x.id === start.runId)?.report).toEqual(computed)
})
