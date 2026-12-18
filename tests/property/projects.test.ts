import { expect, test } from 'vitest'
import fc from 'fast-check'
import { parseBudget } from '../../packages/projects/src/budget'
import { normalize, readiness } from '../../packages/projects/src'
import { writeProject, getProject } from '../../packages/database/src'
import { tempDatabase, input } from '../database'

const amount = fc.integer({ min: 1, max: 999_999_999 })
const options = { seed: 601, numRuns: 1000 }

test('SPEC-001 AC-06 integer JPY round trips across width, padding and grouping', () => {
  fc.assert(
    fc.property(amount, fc.boolean(), fc.boolean(), fc.nat(12), (n, grouped, wide, zeros) => {
      let text = '0'.repeat(zeros) + n
      if (grouped) text = text.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      if (wide) text = text.replace(/\d/g, (d) => '０１２３４５６７８９'[Number(d)])
      expect(parseBudget('　' + text + ' ')).toBe(n)
      for (const bad of [text + '.0', text + 'e2', '-' + text, text + ',00', '¥' + text])
        expect(typeof parseBudget(bad)).toBe('string')
    }),
    options,
  )
})

test('SPEC-001 AC-04/05 normalization is stable and archived projects are never ready', () => {
  fc.assert(
    fc.property(fc.string(), fc.string(), fc.option(amount), (objective, scope, budget) => {
      const fields = normalize({
        ...input,
        objective,
        scope,
        budgetInput: budget?.toString() ?? '',
      })
      expect(
        normalize({
          ...input,
          objective: fields.objective ?? '',
          scope: fields.scope ?? '',
          budgetInput: fields.budgetJpy?.toString() ?? '',
        }),
      ).toEqual(fields)
      expect(readiness(fields, false).readyForPlanning).toBe(
        Boolean(objective.trim() && scope.trim() && budget),
      )
      expect(readiness(fields, true).readyForPlanning).toBe(false)
    }),
    options,
  )
})

test('SPEC-001 AC-03/10/11 shuffled replays preserve receipts and the archived snapshot', () => {
  const { db } = tempDatabase()
  fc.assert(
    fc.property(
      amount,
      fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 1, maxLength: 15 }),
      (budget, order) => {
        const first = { action: 'create', key: crypto.randomUUID(), body: input } as const
        const receipt = writeProject(db, first)
        const target = receipt.projectId
        const second = {
          action: 'update',
          key: crypto.randomUUID(),
          target,
          body: { expectedVersion: 1, fields: { ...input, budgetInput: String(budget) } },
        } as const
        const third = {
          action: 'archive',
          key: crypto.randomUUID(),
          target,
          body: { expectedVersion: 2 },
        } as const
        const receipts = [receipt, writeProject(db, second), writeProject(db, third)]
        const before = getProject(db, target)
        for (const i of order)
          expect(writeProject(db, [first, second, third][i])).toEqual(receipts[i])
        expect(getProject(db, target)).toEqual(before)
        expect(before).toMatchObject({ version: 3, budgetJpy: budget, readyForPlanning: false })
        expect(before.archivedAt).not.toBeNull()
      },
    ),
    { seed: 602, numRuns: 40 },
  )
})
