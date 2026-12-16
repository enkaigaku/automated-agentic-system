import { test, expect } from 'vitest'
import { normalize, readiness } from './fields'

const draft = {
  name: '  项目 ',
  topic: '主题\n换行　',
  objective: ' ',
  scope: '　',
  budgetInput: '',
}
test('AC-02 必填与金额错误一起返回', () => {
  expect(() => normalize({ ...draft, name: '　', topic: ' ', budgetInput: '-1' })).toThrow(
    expect.objectContaining({
      code: 'INVALID_FIELDS',
      fields: {
        name: '请填写项目名称',
        topic: '请填写研究主题',
        budgetInput: '金额应在 1 至 999,999,999 日元之间',
      },
    }),
  )
})
test('AC-01/05 保留换行并从保存值判断规划资格', () => {
  const fields = normalize(draft)
  expect(fields).toEqual({
    name: '项目',
    topic: '主题\n换行',
    objective: null,
    scope: null,
    budgetJpy: null,
  })
  expect(readiness(fields, false)).toEqual({
    missingFields: ['objective', 'scope', 'budgetJpy'],
    readyForPlanning: false,
  })
  const complete = normalize({ ...draft, scope: '范围', objective: '目标', budgetInput: '1' })
  expect(readiness(complete, false).readyForPlanning).toBe(true)
  expect(readiness(complete, true)).toEqual({ missingFields: [], readyForPlanning: false })
})
