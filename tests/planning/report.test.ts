import { it, expect } from 'vitest'
import { buildReport } from '../../packages/planning/src/report'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { trial, key } from './trial'
import { A, B, C, D } from './sources'
import { inputPlan } from './provider'

it.each([true, false])('006 AC-01 至 03 逐题与引用覆盖 · 完整样例 %s', async (full) => {
  const { run, id, start, open, plan } = await trial()
  const content = structuredClone(inputPlan)
  content.questions[0].question = '独居老人占老年人口的比例如何变化？'
  plan.write(id, key(), 'save', { basis: plan.read(id).basis, content })
  plan.write(id, key(), 'confirm', plan.read(id).basis)
  run.command(id, {
    ...start,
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
