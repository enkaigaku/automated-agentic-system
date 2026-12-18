import { test, expect } from 'vitest'
import fc from 'fast-check'
import { parseBudget } from '../../packages/projects/src/budget'
import { parseBudget as original } from './spec001-budget'

test('AC-06 identical budget parsing and error categories since SPEC-001', () => {
  const digits = fc
    .array(fc.constantFrom(...'000123456789９８０,　+-e.¥'), { maxLength: 25 })
    .map((a) => a.join(''))
  const values = fc.oneof(digits, fc.string(), fc.integer().map(String))
  fc.assert(
    fc.property(values, (value) => {
      expect(parseBudget(value)).toEqual(original(value))
    }),
    { seed: 603, numRuns: 2000 },
  )
})
