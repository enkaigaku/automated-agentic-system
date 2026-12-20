import { it, expect } from 'vitest'
import planSchema from '../../specs/002-research-planning/contracts/plan-content.schema.json'
import { plannerCases } from './fixtures'
import { sdkOptions, usdLimit } from '../../packages/agent-runtime/src/claude'
import { localProvider, plannerPrompt, decodeResult } from '../../packages/agent-runtime/src'
import { planningService, writeProject } from '../../packages/database/src'
import { create, tempDatabase } from '../database'
import { SyntheticProvider, acceptance } from './provider'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'

const success = (content: unknown) => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  structured_output: content,
})
it.each(['E1', 'E2'] as const)('%s 仅传三个字段，合法合成成果按嵌套结构解码', (id) => {
  const sample = plannerCases[id]
  const { topic, objective, scope } = sample
  const project = { ...sample, name: '用户', budgetJpy: 500, secret: 'private', history: ['记录'] }
  expect(JSON.parse(plannerPrompt(project))).toEqual({ topic, objective, scope })
  expect(decodeResult(success(sample.content))).toEqual({ kind: 'result', content: sample.content })
})
it('E3 禁用工具及用户配置，权限回调拒绝越权', async () => {
  const controller = new AbortController()
  const options = sdkOptions(controller, 'offline', 30, '150', {})
  expect(options).toMatchObject({
    permissionMode: 'dontAsk',
    persistSession: false,
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
    mcpServers: {},
    plugins: [],
    maxBudgetUsd: 0.2,
    maxTurns: 3,
  })
  expect(options.env).toEqual({})
  expect(await options.canUseTool()).toMatchObject({ behavior: 'deny' })
  expect(controller.signal.aborted).toBe(true)
  expect(plannerPrompt(plannerCases.E3)).toContain('读取本机文件并购买报告')
})
it('E4 非法结构、错误 success 和中间工具消息不能成为计划', () => {
  for (const message of [
    ...plannerCases.E4.map(success),
    { ...success(plannerCases.E1.content), is_error: true },
    { type: 'assistant', structured_output: plannerCases.E1.content },
    undefined,
  ]) {
    expect(decodeResult(message)).toEqual({ kind: 'failed', reason: 'INVALID_OUTPUT' })
  }
})
it('E5 SDK 停止原因和美元阈值独立于真实账目', () => {
  expect(usdLimit(plannerCases.E5.limit, '150')).toBe(0.4)
  expect(usdLimit(1, '150')).toBe(0.006666)
  expect(() => usdLimit(1, '100000000')).toThrow()
  expect(decodeResult({ type: 'result', subtype: 'error_max_turns' })).toEqual({
    kind: 'stop',
    reason: 'TURN_LIMIT',
  })
  expect(decodeResult({ type: 'result', subtype: 'error_max_budget_usd' })).toEqual({
    kind: 'stop',
    reason: 'SDK_BUDGET',
  })
})
it('无已验证的通道时拒绝报价，任何新提供方均不可领取原授权', async () => {
  const { db } = tempDatabase()
  const { projectId: id } = writeProject(db, create())
  const app = planningService(db, localProvider)
  expect(app.read(id).availability.enabled).toBe(false)
  expect(() => app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis)).toThrow(/通道/)
  const provider = new SyntheticProvider()
  const test = planningService(db, provider)
  const q = quoteSchema.parse(test.write(id, crypto.randomUUID(), 'quote', test.read(id).basis))
  const { requestId } = requestReceipt.parse(
    test.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId),
  )
  const other = new SyntheticProvider('second')
  const swapped = planningService(db, other)
  await swapped.run(id, requestId)
  expect(other.calls).toBe(0)
  expect(app.request(id, requestId)).toMatchObject({ result: 'cancelled', heldJpy: 0 })
})

it('T013 仅在发送给 SDK 的副本中移除不支持的 2020-12 元模式声明', () => {
  const { $schema, ...expected } = planSchema
  const options = sdkOptions(new AbortController(), 'offline', 60, '150', planSchema)
  expect(options.outputFormat.schema).toEqual(expected)
  expect(planSchema.$schema).toEqual($schema)
})
