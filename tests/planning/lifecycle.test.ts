import { it, expect, vi } from 'vitest'
import { create, input, tempDatabase } from '../database'
import { writeProject, planningService } from '../../packages/database/src'
import {
  quoteSchema,
  requestReceipt,
  planReceipt,
  type PlanningSignal,
} from '../../packages/planning/src'
import { SyntheticProvider, acceptance, inputPlan, measured } from './provider'

function setup(limit = '100') {
  const { db, open } = tempDatabase()
  const id = writeProject(db, { ...create(), body: { ...input, budgetInput: limit } }).projectId
  const provider = new SyntheticProvider()
  let now = Date.parse('2026-12-01T00:00:00Z')
  const app = planningService(db, provider, () => now)
  const other = planningService(open(), provider, () => now)
  const view = () => app.read(id)
  const quote = () => quoteSchema.parse(app.write(id, crypto.randomUUID(), 'quote', view().basis))
  const authorize = (q = quote(), key: string = crypto.randomUUID()) =>
    requestReceipt.parse(app.write(id, key, 'authorize', acceptance, q.quoteId))
  const edit = (question: string, basis = view().basis) => {
    const content = structuredClone(inputPlan)
    content.questions[0].question = question
    return planReceipt.parse(app.write(id, crypto.randomUUID(), 'save', { basis, content }))
  }
  const confirm = (basis = view().basis) => app.write(id, crypto.randomUUID(), 'confirm', basis)
  const update = (fields: Partial<typeof input>) =>
    writeProject(db, {
      action: 'update',
      key: crypto.randomUUID(),
      target: id,
      body: { expectedVersion: view().basis.projectVersion, fields: { ...input, ...fields } },
    })
  return {
    db,
    open,
    id,
    provider,
    app,
    other,
    view,
    quote,
    authorize,
    edit,
    confirm,
    update,
    tick: () => {
      now += 300000
    },
  }
}

it('AC-01/03 预览、拒绝、报价失效和缺项不计费', () => {
  const { id, app, view, provider, quote, authorize, tick, update } = setup()
  const q = quote()
  app.write(id, crypto.randomUUID(), 'decline', undefined, q.quoteId)
  expect(() => authorize(q)).toThrow()
  const expired = quote()
  tick()
  expect(() => authorize(expired)).toThrow()
  update({ objective: '', scope: '', budgetInput: '' })
  expect(view().missingFields).toHaveLength(3)
  expect(quote).toThrow()
  expect(view().requests).toEqual([])
  expect(provider.calls).toBe(0)
})
it('AC-04/16/23 两连接竞争、拒绝风险、撤销和允许重新授权', async () => {
  const { id, app, provider, view, quote, authorize, other } = setup('30')
  const a = quote(),
    b = quote()
  expect(() =>
    app.write(
      id,
      crypto.randomUUID(),
      'authorize',
      { ...acceptance, acceptOverrun: false },
      a.quoteId,
    ),
  ).toThrow()
  const first = authorize(a)
  expect(authorize(a, first.key)).toEqual(first)
  expect(() => other.write(id, crypto.randomUUID(), 'authorize', acceptance, b.quoteId)).toThrow()
  expect(view().budget.availableJpy).toBe(0)
  app.write(id, crypto.randomUUID(), 'revoke', undefined, first.requestId)
  await other.run(id, first.requestId)
  expect(provider.calls).toBe(0)
  expect(view().budget.availableJpy).toBe(30)
  await app.run(id, authorize().requestId)
  expect(provider.calls).toBe(1)
})
it('AC-05/07/08/20/21 同版修订不可借用、确认后分版，重复生成保留历史', async () => {
  const { id, app, provider, view, authorize, edit, confirm, quote } = setup()
  await app.run(id, authorize().requestId)
  const old = view().basis,
    stale = quote()
  expect(edit('新问题')).toMatchObject({ version: 1, revision: 2 })
  expect(() => edit('旧表单', old)).toThrow()
  expect(() => authorize(stale)).toThrow()
  expect(() => confirm(old)).toThrow()
  confirm()
  confirm()
  expect(edit('确认后')).toMatchObject({ version: 2, revision: 1 })
  expect(edit('确认后').revision).toBe(1)
  expect(edit('继续编辑').version).toBe(2)
  await app.run(id, authorize().requestId)
  expect(provider.calls).toBe(2)
  expect(view().versions.map((v) => v.status)).toEqual(['draft', 'historical', 'historical'])
  expect(view().versions[2].confirmedAt).toBeTruthy()
})
it('AC-14/22 改名保留，范围改回后旧计划仍只读', async () => {
  const { id, app, view, authorize, edit, update, confirm } = setup()
  await app.run(id, authorize().requestId)
  confirm()
  update({ name: '新名称' })
  expect(view().basis.plan?.confirmed).toBe(true)
  update({ scope: '新范围' })
  update({})
  expect(view().versions[0].status).toBe('outdated')
  expect(() => edit('过期')).toThrow()
  await app.run(id, authorize().requestId)
  expect(view().basis.plan?.version).toBe(2)
})
it('AC-11/18/19 重启只核对，重复用量、补发账单和冲突证据', async () => {
  const { id, app, open, view, provider, authorize } = setup()
  provider.events = [{ kind: 'unknown' }]
  const { requestId } = authorize()
  await app.run(id, requestId)
  expect(view().budget.reservedJpy).toBe(30)
  expect(authorize).toThrow()
  const restarted = planningService(open(), provider)
  await restarted.run(id, requestId)
  provider.events = [
    measured,
    measured,
    { kind: 'result', content: inputPlan },
    { kind: 'invoice', invoice: { currency: 'USD', amount: '0.15' } },
  ]
  await restarted.inspect(id, requestId)
  expect(view().budget.settledJpy).toBe(18)
  expect(view().versions).toHaveLength(1)
  expect(provider.calls).toBe(1)
  provider.events = [{ kind: 'invoice', invoice: { currency: 'USD', amount: '0.20' } }]
  await restarted.inspect(id, requestId)
  expect(view().budget.blockedBy).toContain('ANOMALY')
  expect(view().budget.settledJpy).toBe(18)
})
it.each(['archive', 'edit', 'confirm'] as const)(
  'AC-10/15/21 迟到结果不能覆盖 %s',
  async (action) => {
    const { db, id, app, view, provider, authorize, edit, confirm } = setup()
    await app.run(id, authorize().requestId)
    provider.events = [{ kind: 'unknown' }]
    const { requestId } = authorize()
    await app.run(id, requestId)
    if (action === 'archive')
      writeProject(db, {
        action: 'archive',
        target: id,
        key: crypto.randomUUID(),
        body: { expectedVersion: 1 },
      })
    else if (action === 'edit') edit('本地保存')
    else confirm()
    provider.events = [{ kind: 'result', content: inputPlan }, measured]
    await app.inspect(id, requestId)
    expect(view().versions).toHaveLength(1)
    expect(view().budget.settledJpy).toBe(36)
    expect(view().requests.find((r) => r.requestId === requestId)?.result).toBe('stale')
    if (action === 'archive') expect(() => edit('归档后')).toThrow()
  },
)
it.each([58, 67])('AC-23/24 停止后迟到结果无效，估算与实结 %i 分离', async (paid) => {
  const { id, app, view, provider, authorize } = setup()
  provider.config = {
    ...provider.config,
    mode: 'invoice',
    currency: 'JPY',
    fxJpyPerUnit: '1',
    rates: [{ category: 'x', unitSize: 1, unitPrice: '1', quotedUnits: 60 }],
  }
  provider.events = [
    { kind: 'progress', estimateJpy: 45 },
    { kind: 'progress', estimateJpy: 67 },
    { kind: 'result', content: inputPlan },
  ]
  const { requestId } = authorize()
  await app.run(id, requestId)
  expect(provider.aborted).toBe(true)
  expect(view().budget.settledJpy).toBe(0)
  expect(view().requests[0].heldJpy).toBe(60)
  const invoice: PlanningSignal = {
    kind: 'invoice',
    invoice: { currency: 'JPY', amount: String(paid) },
  }
  provider.events = [{ kind: 'result', content: inputPlan }, invoice, invoice]
  await app.inspect(id, requestId)
  expect(view().versions).toHaveLength(0)
  expect(view().requests[0].overrunJpy).toBe(Math.max(0, paid - 60))
  expect(view().budget.availableJpy).toBe(100 - paid)
})

it('AC-13 同键重放识别规范化内容，事务回滚后允许原键重试', async () => {
  const { db, id, app, view, authorize, open, provider } = setup()
  await app.run(id, authorize().requestId)
  const key = crypto.randomUUID(),
    basis = view().basis,
    content = structuredClone(inputPlan)
  content.questions[0].question = ' 修改 '
  db.$client.exec(
    "CREATE TRIGGER lose BEFORE INSERT ON planning_receipts BEGIN SELECT RAISE(ABORT,'rollback'); END",
  )
  const save = () => app.write(id, key, 'save', { basis, content })
  expect(save).toThrow(/rollback/)
  expect(view().basis).toEqual(basis)
  db.$client.exec('DROP TRIGGER lose')
  const receipt = save()
  app.write(id, crypto.randomUUID(), 'confirm', view().basis)
  const restarted = planningService(open(), provider)
  content.questions[0].question = '修改'
  expect(restarted.write(id, key, 'save', { content, basis })).toEqual(receipt)
  content.questions[0].question = '另一个问题'
  expect(save).toThrow(/提交标识/)
})
it('SQLite 强制项目归属、活动唯一和非负整数金额', () => {
  const { db, authorize, quote } = setup()
  const { requestId } = authorize()
  const next = quote()
  const otherId = writeProject(db, create()).projectId
  const sql = db.$client
  expect(() =>
    sql
      .prepare('INSERT INTO plan_versions VALUES (?,1,0,?,?)')
      .run(otherId, requestId, '{"version":1}'),
  ).toThrow(/FOREIGN KEY/)
  expect(() =>
    sql
      .prepare(
        "INSERT INTO planning_requests (id,project_id,quote_id,attempt_id,snapshot) SELECT 'new',project_id,?,'attempt',json_set(snapshot,'$.quote.quoteId',?,'$.requestId','new') FROM planning_requests",
      )
      .run(next.quoteId, next.quoteId),
  ).toThrow(/UNIQUE/)
  for (const amount of [-1, 0.5, null, '1', Number.MAX_SAFE_INTEGER + 1]) {
    expect(() =>
      sql
        .prepare("UPDATE planning_requests SET snapshot=json_set(snapshot,'$.heldJpy',?)")
        .run(amount),
    ).toThrow(/planning_amounts/)
  }
})
it('AC-06 非法成果不落库，费用独立结算且不留原文', async () => {
  const { app, provider, id, authorize, view } = setup()
  provider.events = [{ kind: 'result', content: { questions: [] } }, measured]
  await app.run(id, authorize().requestId)
  expect(view().versions).toEqual([])
  expect(view().requests[0]).toMatchObject({
    result: 'failed',
    reason: 'INVALID_OUTPUT',
    settledJpy: 18,
  })
})
it('AC-04/17 不足一日元拒绝授权，配置更新需重报，发出后锁价', async () => {
  const { app, provider, id, authorize, view, quote, update } = setup('29')
  expect(authorize).toThrow(/1 日元/)
  update({ budgetInput: '100' })
  const prior = quote()
  provider.config.configVersion = '2'
  expect(() => authorize(prior)).toThrow(/报价已变化/)
  provider.events = [{ kind: 'unknown' }]
  const { requestId } = authorize()
  await app.run(id, requestId)
  provider.config.fxJpyPerUnit = provider.config.jpyPerUsd = '160'
  provider.events = [measured]
  await app.inspect(id, requestId)
  expect(view().budget.settledJpy).toBe(18)
  expect(authorize).toThrow()
  expect(quote().softLimitJpy).toBe(32)
})
it('AC-16/18 派发先赢，费用先到，超额与项目缺口均为一日元', async () => {
  const { app, other, provider, id, authorize, view } = setup('30')
  provider.config.mode = 'invoice'
  provider.events = [{ kind: 'invoice', invoice: { currency: 'USD', amount: '0.201' } }]
  const { requestId } = authorize()
  const first = app.run(id, requestId)
  expect(() => other.write(id, crypto.randomUUID(), 'revoke', undefined, requestId)).toThrow(
    /已处理/,
  )
  await Promise.all([first, other.run(id, requestId)])
  expect(provider.calls).toBe(1)
  expect(view().requests[0]).toMatchObject({ overrunJpy: 1, settledJpy: 31, result: 'unknown' })
  expect(view().budget).toMatchObject({ availableJpy: 0, shortfallJpy: 1 })
  provider.events = [{ kind: 'result', content: inputPlan }]
  await other.inspect(id, requestId)
  expect(view().versions).toHaveLength(1)
  expect(view().budget.blockedBy).toEqual(['INSUFFICIENT'])
})
it.each(['SOFT_LIMIT', 'SDK_BUDGET', 'MONITOR_LOST'] as const)(
  'AC-23 首次停止原因 %s 保留，结果与费用独立',
  async (reason) => {
    const { app, provider, id, authorize, view } = setup()
    provider.events = [
      reason === 'SOFT_LIMIT' ? { kind: 'progress', estimateJpy: 30 } : { kind: 'stop', reason },
      { kind: 'result', content: inputPlan },
    ]
    const { requestId } = authorize()
    await app.run(id, requestId)
    expect(provider.aborted).toBe(true)
    expect(view().requests[0]).toMatchObject({ stop: { reason }, heldJpy: 30 })
    provider.events = [
      { kind: 'stop', reason: 'TIMEOUT' },
      { kind: 'failed', reason: 'INTERRUPTED' },
      measured,
    ]
    await app.inspect(id, requestId)
    expect(view().requests[0]).toMatchObject({
      stop: { reason },
      result: 'stopped',
      settledJpy: 18,
    })
    expect(view().versions).toEqual([])
  },
)

it('AC-11 重复结果不能覆盖原草稿，冲突结果须阻止再次授权', async () => {
  const { app, provider, id, authorize, view, edit } = setup()
  const { requestId } = authorize()
  await app.run(id, requestId)
  edit('手动修订')
  await app.inspect(id, requestId)
  expect(view().budget.blockedBy).toEqual([])
  const different = structuredClone(inputPlan)
  different.questions[0].question = '不同的第二份结果'
  provider.events = [{ kind: 'result', content: different }]
  await app.inspect(id, requestId)
  expect(view().versions[0].content.questions[0].question).toBe('手动修订')
  expect(view().budget.blockedBy).toContain('ANOMALY')
  expect(authorize).toThrow()
})
it('AC-12 仅证实未发出才释放，失败的付费用量仍核算', async () => {
  const { app, provider, id, authorize, view } = setup()
  provider.events = [{ kind: 'failed', reason: 'NOT_SENT' }]
  await app.run(id, authorize().requestId)
  expect(view().budget).toMatchObject({ settledJpy: 0, reservedJpy: 0 })
  provider.events = [{ kind: 'failed', reason: 'DENIED' }]
  const { requestId } = authorize()
  await app.run(id, requestId)
  expect(view().budget.reservedJpy).toBe(30)
  expect(authorize).toThrow()
  provider.events = [measured]
  await app.inspect(id, requestId)
  expect(view().budget).toMatchObject({ settledJpy: 18, reservedJpy: 0 })
  expect(view().versions).toHaveLength(0)
})
it('AC-23 生成期间确认用量达到阈值也要请求停止', async () => {
  const { app, provider, id, authorize, view } = setup()
  provider.events = [
    { kind: 'usage', usage: [{ category: 'tokens', units: 2000 }] },
    { kind: 'result', content: inputPlan },
  ]
  await app.run(id, authorize().requestId)
  expect(provider.aborted).toBe(true)
  expect(view().versions).toHaveLength(0)
  expect(view().requests[0]).toMatchObject({ stop: { reason: 'SOFT_LIMIT' }, settledJpy: 30 })
})
it('AC-03/14 项目写入使待发授权失效，发出后预算不足时中止', async () => {
  const { app, provider, id, authorize, view, update } = setup()
  const old = authorize()
  update({ budgetInput: '30' })
  await app.run(id, old.requestId)
  expect(provider.calls).toBe(0)
  expect(view().budget.reservedJpy).toBe(0)
  provider.events = [
    { kind: 'progress', estimateJpy: 1 },
    { kind: 'result', content: inputPlan },
  ]
  const { requestId } = authorize()
  const running = app.run(id, requestId)
  update({ budgetInput: '10' })
  await running
  expect(provider.aborted).toBe(true)
  expect(app.request(id, requestId)).toMatchObject({ stop: { reason: 'BALANCE' }, heldJpy: 30 })
})
it('AC-03 失效配置不可报价也不可派发', async () => {
  const { app, provider, id, authorize, view, quote } = setup()
  const { requestId } = authorize()
  provider.config.validUntil = '2026-12-01T00:00:00Z'
  expect(quote).toThrow()
  expect(view().availability.enabled).toBe(false)
  await app.run(id, requestId)
  expect(provider.calls).toBe(0)
  expect(view().budget.reservedJpy).toBe(0)
})

it('AC-12/23 上游不响应中止时，90 秒后结束本地等待并保留预留', async () => {
  const { app, provider, id, authorize, view } = setup()
  const { requestId } = authorize()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const original = provider.generate.bind(provider)
  provider.generate = async function* (ticket, signal) {
    await gate
    yield* original(ticket, signal)
  }
  vi.useFakeTimers()
  try {
    let finished = false
    const running = app.run(id, requestId).then(() => {
      finished = true
    })
    await vi.advanceTimersByTimeAsync(90000)
    const timedOut = finished
    release()
    await running
    expect(timedOut).toBe(true)
    expect(view().requests[0]).toMatchObject({
      stop: { reason: 'TIMEOUT' },
      heldJpy: 30,
      result: 'unknown',
    })
    expect(view().versions).toHaveLength(0)
  } finally {
    vi.useRealTimers()
  }
})

it('AC-18 账单币种冲突时保留未决预留，后续普通账单不能解除', async () => {
  const { app, provider, id, authorize, update, view } = setup()
  provider.config.mode = 'invoice'
  provider.events = [{ kind: 'invoice', invoice: { currency: 'JPY', amount: '10' } }]
  const { requestId } = authorize()
  await app.run(id, requestId)
  update({ budgetInput: '500' })
  provider.events = [{ kind: 'invoice', invoice: { currency: 'USD', amount: '0.10' } }]
  await app.inspect(id, requestId)
  expect(app.request(id, requestId)).toMatchObject({
    billing: 'anomaly',
    heldJpy: 30,
    settledJpy: null,
  })
  expect(view().budget.blockedBy).toContain('ANOMALY')
  expect(authorize).toThrow()
})
