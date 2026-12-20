import { expect, it } from 'vitest'
import { requestBlocks, planStatus } from './state'

it.each([
  ['reserved', 'held', ['ACTIVE']],
  ['dispatching', 'settled', ['ACTIVE']],
  ['unknown', 'released', ['ACTIVE', 'UNKNOWN']],
  ['succeeded', 'pending', ['UNKNOWN']],
  ['stopped', 'pending', ['UNKNOWN']],
  ['stale', 'anomaly', ['ANOMALY']],
  ['failed', 'settled', []],
  ['cancelled', 'released', []],
] as const)('授权阻断与结果、费用分别核对 %s %s', (result, billing, expected) => {
  expect(requestBlocks([{ result, billing }])).toEqual(expected)
})

it('归档与历史优先于确认，重新输入同一内容不能恢复旧版', () => {
  expect(planStatus(true, false, false, true)).toBe('archived')
  expect(planStatus(false, false, false, true)).toBe('outdated')
  expect(planStatus(false, true, false, true)).toBe('historical')
  expect(planStatus(false, true, true, true)).toBe('confirmed')
  expect(planStatus(false, true, true, false)).toBe('draft')
})
