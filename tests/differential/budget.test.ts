import { test, expect } from 'vitest'
import fc from 'fast-check'
import { parseBudget } from '../../packages/projects/src/budget'
import { parseBudget as original } from './spec001-budget'

// spec001-budget.ts is a byte-for-byte copy of 5e08839:packages/projects/src/budget.ts.
// Contract examples live in budget.test.ts alongside the production parser.
test('SPEC-001 AC-06 budget parsing and error categories match 5e08839', () => {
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
