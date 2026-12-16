import { test, expect } from 'vitest'
import { parseBudget } from './budget'

test.each([
  ['', null],
  ['　', null],
  ['1', 1],
  ['５０００', 5000],
  ['5,000', 5000],
  ['0005', 5],
  ['0,001', 1],
  ['00,500', 500],
  [' ００１,２３４ ', 1234],
  ['999999999', 999999999],
] as const)('AC-06 接受 %s', (text, value) => expect(parseBudget(text)).toBe(value))
test.each(['0', '-1', '-１,０００', '1000000000'])('AC-06 越界 %s', (text) =>
  expect(parseBudget(text)).toMatch(/金额应在/),
)
test.each(['1.5', '1.00', '1e3', '¥500', '50,00', '-1.0', '+1'])('AC-06 格式错误 %s', (text) =>
  expect(parseBudget(text)).toMatch(/整数.*分组/),
)
