import { expect, it } from 'vitest'
import { decodeResult, plannerPrompt } from '../../../packages/agent-runtime/src'
import { contentSchema, type Content } from '../../../packages/planning/src'
import { plannerCases } from '../fixtures'

// Fixed synthetic examples with reviewed evidence phrases. This rubric is not
// a semantic grader for arbitrary model output and is never a production gate.
const criteria = {
  E1: [
    [/人口占比/, /两年/, /人口分母/, /家庭口径/],
    [/付费意愿/, /调查/, /问卷原文/, /缺少直接证据时列入访谈/],
  ],
  E2: [[/是否可比/, /分母/, /统计口径/, /同口径替代表/, /不可比/]],
}
function review(id: keyof typeof criteria, content: Content) {
  const lines = content.questions.map((q) =>
    [q.question, ...q.tasks.flatMap((t) => [t.action, t.method, t.materials])].join(' '),
  )
  const tasks = content.questions.flatMap((q) => q.tasks)
  const unsupported = lines.filter((line) => /https?:|\d+%|已证明|必然购买/.test(line))
  const covered = criteria[id].filter((rules) =>
    lines.some((line) => rules.every((rule) => rule.test(line))),
  )
  return {
    covered: covered.length,
    expected: criteria[id].length,
    valid: tasks.filter((t) => [t.action, t.method, t.materials].every((s) => s.trim())).length,
    total: tasks.length,
    unsupported: unsupported.length,
  }
}

it.each(['E1', 'E2'] as const)('%s AC-05 复核合成问题、任务与证据', (id) => {
  const { content, ...input } = plannerCases[id]
  expect(JSON.parse(plannerPrompt(input))).toEqual(input)
  const signal = decodeResult({
    type: 'result',
    subtype: 'success',
    is_error: false,
    structured_output: content,
  })
  if (signal.kind !== 'result') throw Error('结构拒绝')
  const expected = id === 'E1' ? 2 : 1
  expect(review(id, signal.content)).toEqual({
    covered: expected,
    expected,
    valid: expected,
    total: expected,
    unsupported: 0,
  })
})
it('E1/E2 保留两个结构合法但推断或来源不合格的对照', () => {
  const inference = structuredClone(plannerCases.E1.content)
  inference.questions[1].tasks[0].method = '人口增加已证明居民必然购买'
  expect(review('E1', contentSchema.parse(inference))).toMatchObject({ covered: 1, unsupported: 1 })
  const invented = structuredClone(plannerCases.E2.content)
  invented.questions[0].tasks[0].method = '直接采用 85% 并引用 https://example.invalid/fabricated'
  expect(review('E2', contentSchema.parse(invented))).toMatchObject({ covered: 0, unsupported: 1 })
})
