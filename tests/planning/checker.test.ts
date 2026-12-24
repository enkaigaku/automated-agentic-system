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

it('005 AC-02 排除推测、否定、复合句，保留有效人口名称', () => {
  const read = (text: string) => checkQuestion(population, library(material({ ...A, text })).items)
  const rejected = [
    '甲地区2021年另有报道，' + A.text,
    '据统计;' + A.text,
    '报道,' + A.text,
    '据称' + A.text,
    '据报道' + A.text,
    ...['将', '可能', '并没有', '无', '未', '不会', '预期', '或将', '预计', '未曾'].map((w) =>
      A.text.replace('占', w + '占'),
    ),
  ]
  for (const text of rejected) expect(read(text).metrics, text).toHaveLength(0)
  for (const base of ['当地未成年人口', '当地低于65岁人口', '超过65岁的人口', '当地非学生人口']) {
    const text = '无锡2022年学生占' + base + '的20%'
    expect(read(text).metrics, text).toHaveLength(1)
  }
})
it('005 AC-01/03 待复核与转载分别列出', () => {
  const { items } = library(material(A, C, D, { ...B, text: '没有可比数据' }))
  const result = checkQuestion(population, items)
  expect(result.unparsed).toEqual([items[3]])
  expect(result.copies).toEqual([items[2]])
})
