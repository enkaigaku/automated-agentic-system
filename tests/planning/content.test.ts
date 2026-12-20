import { expect, it } from 'vitest'
import { planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { create, input, tempDatabase } from '../database'
import { acceptance, bill, billing, inputPlan, SyntheticProvider } from './provider'
import { plannerCases } from './fixtures'

function setup() {
  const { db, open } = tempDatabase()
  const id = writeProject(db, create()).projectId
  const provider = new SyntheticProvider()
  provider.config = billing('JPY', '30')
  const service = planningService(db, provider)
  const view = () => service.read(id)
  const quote = () =>
    quoteSchema.parse(service.write(id, crypto.randomUUID(), 'quote', view().basis))
  const start = () => {
    const q = quote()
    return requestReceipt.parse(
      service.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId),
    ).requestId
  }
  const run = async () => {
    const rid = start()
    await service.run(id, rid)
    return service.request(id, rid)
  }
  const update = (fields: Partial<typeof input>) =>
    writeProject(db, {
      action: 'update',
      key: crypto.randomUUID(),
      target: id,
      body: { expectedVersion: view().basis.projectVersion, fields: { ...input, ...fields } },
    })
  return {
    service,
    id,
    provider,
    run,
    view,
    quote,
    start,
    update,
    reopen: () => planningService(open(), provider),
  }
}
const q = inputPlan.questions[0]
const samples = [
  ['无法解析', '{broken'],
  ['空问题', plannerCases.E4[0]],
  ['重复问题', plannerCases.E4[1]],
  ['空白问题', { questions: [{ ...q, question: '  ' }] }],
  ['任务缺失', { questions: [{ ...q, tasks: [] }] }],
  ['任务标识与问题重复', { questions: [{ ...q, tasks: [{ ...q.tasks[0], id: q.id }] }] }],
  ['游离任务', { ...inputPlan, tasks: q.tasks }],
  ['模型改写范围', { ...inputPlan, scope: '越权' }],
] as const
it.each(samples)('AC-06/12 已有 v1，%s 失败仍只结算 8 日元', async (_, content) => {
  const { service, id, provider, run, view, reopen } = setup()
  provider.events = [{ kind: 'result', content: inputPlan }, bill('10')]
  await run()
  const before = view().versions
  expect(before).toHaveLength(1)
  provider.events = [{ kind: 'result', content: inputPlan }, bill('8'), bill('8')]
  provider.patch = ({ signal }) =>
    signal.kind === 'result' ? { signal: { kind: 'result', content } } : {}
  const r = await run()
  expect(r).toMatchObject({ result: 'failed', reason: 'INVALID_OUTPUT', settledJpy: 8, heldJpy: 0 })
  await service.run(id, r.requestId)
  const restart = reopen()
  await restart.inspect(id, r.requestId)
  expect(restart.read(id).budget.settledJpy).toBe(18)
  expect(restart.read(id).versions).toEqual(before)
  expect(provider.calls).toBe(2)
})

it.each(['topic', 'objective', 'scope'] as const)(
  'AC-14/22 改名与调预算保留确认，修改 %s 后恢复原文仍须重新授权',
  async (field) => {
    const { service, id, provider, run, view, update, quote } = setup()
    provider.events = [{ kind: 'result', content: inputPlan }, bill('18')]
    await run()
    service.write(id, crypto.randomUUID(), 'confirm', view().basis)
    const original = view().versions[0]
    update({ name: '新名称' })
    update({ budgetInput: '' })
    expect(quote).toThrow(/补齐/)
    expect(view().budget.settledJpy).toBe(18)
    update({ budgetInput: '17' })
    expect(view().budget.shortfallJpy).toBe(1)
    update({})
    expect(view().versions[0]).toEqual(original)
    const old = view().basis
    update({ [field]: '改变' })
    update({})
    expect(view().basis.plan).toBeNull()
    expect(view().versions[0].status).toBe('outdated')
    expect(() =>
      service.write(id, crypto.randomUUID(), 'save', { basis: old, content: inputPlan }),
    ).toThrow()
    expect(() => service.write(id, crypto.randomUUID(), 'confirm', old)).toThrow()
    expect(provider.calls).toBe(1)
    await run()
    expect(view().basis.plan).toMatchObject({ version: 2, confirmed: false })
    expect(view().versions[1].confirmedAt).toBe(original.confirmedAt)
  },
)

it('AC-21 改回原文也不能用旧修订保存、确认或授权', async () => {
  const { service, id, provider, view, run, quote } = setup()
  provider.events = [{ kind: 'result', content: inputPlan }, bill('1')]
  await run()
  const offer = quote()
  const content = structuredClone(inputPlan)
  content.questions[0].tasks[0].method = '另一方法'
  for (const draft of [content, inputPlan])
    service.write(id, crypto.randomUUID(), 'save', { basis: view().basis, content: draft })
  expect(view().basis.plan?.revision).toBe(3)
  expect(() => service.write(id, crypto.randomUUID(), 'confirm', offer.basis)).toThrow(/已更新/)
  expect(() =>
    service.write(id, crypto.randomUUID(), 'save', { basis: offer.basis, content }),
  ).toThrow(/已更新/)
  expect(() =>
    service.write(id, crypto.randomUUID(), 'authorize', acceptance, offer.quoteId),
  ).toThrow(/已更新/)
  expect(view().budget.reservedJpy).toBe(0)
  expect(provider.calls).toBe(1)
})

it.each(['不能监控和中止', '不能阻止额外扣费'])(
  'AC-03/19 通道失去能力时撤销未派发预留，%s',
  async (reason) => {
    const { service, id, provider, view, start, quote } = setup()
    const rid = start()
    provider.capabilities = () => ({ enabled: false, reason })
    expect(view().availability).toEqual({ enabled: false, reason })
    expect(quote).toThrow()
    await service.run(id, rid)
    expect(provider.calls).toBe(0)
    expect(view().budget.reservedJpy).toBe(0)
    expect(service.request(id, rid).result).toBe('cancelled')
  },
)

it.each([
  ['缺失费率', { rates: [] }],
  ['缺失汇率', { fxJpyPerUnit: '' }],
  ['未来汇率', { fxAsOf: '2098-12-31T00:00:00.000Z' }],
])('AC-03 %s 阻断报价与已授权未领取的请求', async (_, invalid) => {
  const { service, id, provider, view, start, quote } = setup()
  const rid = start()
  Object.assign(provider.config, invalid)
  expect(view().availability.enabled).toBe(false)
  expect(quote).toThrow(/计价配置不可用/)
  await service.run(id, rid)
  expect(service.request(id, rid)).toMatchObject({ result: 'cancelled', heldJpy: 0 })
  expect(provider.calls).toBe(0)
})
