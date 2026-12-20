import { expect, it } from 'vitest'
import fc from 'fast-check'
import { acceptanceSchema, contentSchema, cost, invoiceCost, budget, stopReason } from './index'

const rate = { category: 'input', unitSize: 1000, unitPrice: '0.10', quotedUnits: 2000 }
const q = { rates: [rate], fxJpyPerUnit: '150' }
it('AC-02/17 先求和再换算，最后向上取整', () => {
  expect(invoiceCost('0.401', '150')).toBe(61)
  expect(invoiceCost('0.401', '160')).toBe(65)
  expect(invoiceCost('0.201', '150')).toBe(31)
  expect(
    cost({
      rates: ['a', 'b'].map((category) => ({ ...rate, category, quotedUnits: 10 })),
      fxJpyPerUnit: '150',
    }),
  ).toBe(1)
  expect(invoiceCost('0.07', '100')).toBe(7)
  expect(() => invoiceCost('0.1e4', '1')).toThrow()
})
it('AC-19 订阅分类用量不得缺失或重复', () => {
  expect(cost(q)).toBe(30)
  expect(cost(q, [{ category: 'input', units: 1200 }])).toBe(18)
  for (const usage of [
    [],
    [{ category: 'other', units: 0 }],
    [
      { category: 'input', units: 1 },
      { category: 'input', units: 2 },
    ],
  ]) {
    expect(() => cost(q, usage)).toThrow()
  }
})
it('AC-16/24 余额和缺口守恒，估算不扣款', () => {
  fc.assert(
    fc.property(
      fc.nat(999999998),
      fc.nat(999999999),
      fc.nat(999999999),
      (n, settledJpy, heldJpy) => {
        const x = budget(n + 1, [{ settledJpy, heldJpy }])
        expect((x.availableJpy ?? 0) - x.shortfallJpy).toBe(n + 1 - settledJpy - heldJpy)
        expect(Math.min(x.availableJpy ?? 0, x.shortfallJpy)).toBe(0)
      },
    ),
    { seed: 20261220, numRuns: 500 },
  )
})
it('AC-06/07 问题任务标识全局唯一，禁止额外字段和空白', () => {
  const task = { id: 't', action: '查原表', method: '比较分母', materials: '统计表' }
  const question = { id: 'q', question: '趋势？', tasks: [task] }
  expect(contentSchema.safeParse({ questions: [question] }).success).toBe(true)
  for (const tasks of [
    [],
    [task, task],
    [{ ...task, id: 'q' }],
    [{ ...task, action: '　' }],
    [{ ...task, tool: 'read' }],
  ]) {
    expect(contentSchema.safeParse({ questions: [{ ...question, tasks }] }).success).toBe(false)
  }
})
it('AC-23 未确认风险不能授权，恰好达到或越过阈值均停止', () => {
  expect(
    acceptanceSchema.safeParse({ riskVersion: 'planning-soft-v1', acceptOverrun: false }).success,
  ).toBe(false)
  expect([45, 60, 67].map((n) => stopReason(60, n))).toEqual([null, 'SOFT_LIMIT', 'SOFT_LIMIT'])
})
