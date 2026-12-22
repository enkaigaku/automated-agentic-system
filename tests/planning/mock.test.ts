import { expect, it } from 'vitest'
import { planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { mockProvider } from '../../packages/agent-runtime/src/mock'
import { create, tempDatabase } from '../database'
import { acceptance } from './provider'

it('002B AC-03 模拟拒绝不生成，逐次授权后只记一次模拟费用', async () => {
  const { db, open } = tempDatabase()
  const id = writeProject(db, create()).projectId
  const service = planningService(db, mockProvider)
  const quote = () =>
    quoteSchema.parse(service.write(id, crypto.randomUUID(), 'quote', service.read(id).basis))
  service.write(id, crypto.randomUUID(), 'decline', undefined, quote().quoteId)
  const q = quote()
  expect(q.softLimitJpy).toBe(100)
  expect(q.model).toContain('mock')
  expect(() =>
    service.write(
      id,
      crypto.randomUUID(),
      'authorize',
      { ...acceptance, acceptOverrun: false },
      q.quoteId,
    ),
  ).toThrow()
  expect(service.read(id).versions).toHaveLength(0)
  const { requestId } = requestReceipt.parse(
    service.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId),
  )
  await service.run(id, requestId)
  expect(service.request(id, requestId)).toMatchObject({
    result: 'succeeded',
    billing: 'settled',
    settledJpy: 3,
  })
  const next = planningService(open(), mockProvider)
  await next.inspect(id, requestId)
  expect(next.read(id).versions).toHaveLength(1)
  expect(next.read(id).budget.availableJpy).toBe(4997)
})
