import { it, expect } from 'vitest'
import { checkQuestion } from '../../packages/planning/src/checker'
import { library } from '../../packages/planning/src/evidence'
import { A, B, C, D, material } from './sources'
import { inputPlan } from './provider'

const [population, payment] = inputPlan.questions
it('005 AC-01、02 同口径、分母差异和转载', () => {
  const { items } = library(material(A, B, C, D))
  const checked = checkQuestion(population, items)
  expect(checked.metrics).toHaveLength(3)
  const m = checked.metrics[0]
  expect(m.part).toBe('独居老人')
  expect(m.base).toBe('当地65岁及以上人口')
  expect(m.support).toEqual([items[0].id])
  expect(m.limits).toContain(items[1].id)
  expect(checked.changes).toEqual([
    expect.objectContaining({ delta: 2, refs: [items[0].id, items[2].id] }),
  ])
  expect(checkQuestion(payment, items).metrics).toEqual([])
})
it('005 AC-02 同年冲突阻止趋势，转述、预测、否定不推算', () => {
  const { items } = library(
    material(A, C, { ...C, url: B.url, text: C.text.replace('22%', '23%') }),
  )
  const result = checkQuestion(population, items)
  expect(result.metrics[1].against).toEqual([items[2].id])
  expect(result.changes).toHaveLength(0)
  expect(result.gaps.join('')).toContain('冲突')
  for (const prefix of ['预计', '并非', '有人声称']) {
    expect(
      checkQuestion(population, library(material({ ...C, text: prefix + C.text })).items).metrics,
    ).toHaveLength(0)
  }
})
it('005 AC-03 不同分母无趋势，付费意愿需直接证据', () => {
  const { items } = library(material(A, B))
  const result = checkQuestion(population, items)
  expect(result.gaps.join('')).toContain('同口径')
  expect(result.changes).toHaveLength(0)
  expect(checkQuestion(payment, items).gaps.join('')).toContain('付费意愿')
})
