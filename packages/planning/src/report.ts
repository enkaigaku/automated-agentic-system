import { z } from 'zod'
import { library } from './evidence'
import { checkQuestion } from './checker'
import type { Run } from './research'

const statement = z.strictObject({ text: z.string().min(1), refs: z.array(z.uuid()).min(1) })

export const reportSchema = z.strictObject({
  version: z.literal(1),
  runId: z.uuid(),
  planVersion: z.int(),
  sections: z
    .array(
      z.strictObject({
        question: z.string(),
        facts: z.array(statement).max(8),
        analysis: z.array(statement).max(3),
        gaps: z.array(z.string()),
      }),
    )
    .min(1),
})

export function buildReport(run: Run): z.infer<typeof reportSchema> {
  const { items } = library(run.records)
  const sections = run.plan.content.questions.map((question) => {
    const { metrics, changes, gaps, sources } = checkQuestion(question, items)
    const facts = sources
      .filter((x) => x.origin && !x.copy)
      .slice(0, 8)
      .map((x) => ({ text: x.text, refs: [x.id] }))
    const analysis = changes.slice(0, 3).map(({ from, to, delta, refs }) => {
      const change =
        delta === 0 ? '持平' : (delta > 0 ? '增加 ' : '下降 ') + Math.abs(delta) + ' 个百分点'
      return {
        text:
          from.area +
          ' · ' +
          from.part +
          '占' +
          from.base +
          '的比例，从 ' +
          from.year +
          ' 年的 ' +
          from.value +
          '% 到 ' +
          to.year +
          ' 年的 ' +
          to.value +
          '%，' +
          change +
          '。',
        refs,
      }
    })
    if (metrics.some((m) => m.limits.length))
      gaps.push('资料涉及不同地区、指标或分母，仅在同一组内比较。')
    if (sources.length > 8 || changes.length > 3)
      gaps.push('正文仅展示部分材料，完整内容见逐条核查和证据库。')
    if (run.tasks.some((t) => t.question === question.id && t.state !== 'done'))
      gaps.push('部分任务未完成，仍需补采。')
    return { question: question.question, facts, analysis, gaps }
  })
  return reportSchema.parse({ runId: run.id, version: 1, planVersion: run.plan.version, sections })
}

export function tryReport(run: Run) {
  try {
    return buildReport(run)
  } catch {
    // An unavailable derived view cannot veto cancellation or settlement.
    return undefined
  }
}
