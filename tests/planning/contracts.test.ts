import { apiProfile } from './api-profile'
import { readFileSync } from 'node:fs'
import { it, expect } from 'vitest'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import contentSchema from '../../specs/002-research-planning/contracts/plan-content.schema.json'
import { planningService, writeProject } from '../../packages/database/src'
import {
  overviewSchema,
  quoteSchema,
  requestSchema,
  requestReceipt,
  planReceipt,
} from '../../packages/planning/src'
import { SyntheticProvider, acceptance, inputPlan } from './provider'
import { create, tempDatabase } from '../database'

const ajv = new Ajv2020({ strict: false, validateFormats: false })
const document: unknown = parse(
  readFileSync('specs/002-research-planning/contracts/planning.openapi.yaml', 'utf8'),
)
if (typeof document !== 'object' || !document) throw Error('OpenAPI 文件无效')
const spec = document
ajv.addSchema(contentSchema, 'plan-content.schema.json')
function valid(name: string, value: unknown) {
  const check = ajv.compile({ $ref: '#/components/schemas/' + name, ...spec })
  expect(check(value), ajv.errorsText(check.errors)).toBe(true)
}
it('OpenAPI 3.1 报价、授权、计划、概览与回执对应数据库结果', async () => {
  const { db } = tempDatabase()
  const { projectId: id } = writeProject(db, create())
  const app = planningService(db, new SyntheticProvider(), () => Date.UTC(2026, 11, 1))
  const quote = quoteSchema.parse(app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis))
  valid('Quote', quote)
  valid('RiskAcceptance', acceptance)
  const receipt = requestReceipt.parse(
    app.write(id, crypto.randomUUID(), 'authorize', acceptance, quote.quoteId),
  )
  valid('Receipt', receipt)
  expect(planReceipt.safeParse(receipt).success).toBe(false)
  await app.run(id, receipt.requestId)
  const overview = app.read(id)
  valid('Overview', overview)
  const edit = { basis: overview.basis, content: inputPlan }
  valid('Edit', edit)
  valid('PlanReceipt', app.write(id, crypto.randomUUID(), 'save', edit))
  valid('PlanReceipt', app.write(id, crypto.randomUUID(), 'confirm', overview.basis))
  const r = overview.requests[0]
  for (const change of [
    { heldJpy: 1 },
    { overrunJpy: 4 },
    { settledJpy: 0 },
    { resultVersion: null },
    { billing: 'released' },
    { invoice: { amount: '1', currency: 'JPY' } },
  ]) {
    expect(requestSchema.safeParse({ ...r, ...change }).success, JSON.stringify(change)).toBe(false)
  }
  expect(overviewSchema.safeParse({ ...overview, projectId: crypto.randomUUID() }).success).toBe(
    false,
  )
  expect(
    overviewSchema.safeParse({ ...overview, budget: { ...overview.budget, settledJpy: 0 } })
      .success,
  ).toBe(false)
})

it('002A AC-01/03/08 报价独立模式、锁定美元费率和完整分类', () => {
  const { db } = tempDatabase()
  const { projectId: id } = writeProject(db, create())
  const provider = new SyntheticProvider()
  provider.config = structuredClone(apiProfile)
  const app = planningService(db, provider, () => Date.UTC(2026, 11, 1))
  const q = quoteSchema.parse(app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis))
  valid('Quote', q)
  expect(q).toMatchObject({ mode: 'api_usage', softLimitJpy: 61 })
  for (const change of [
    { mode: 'unknown' },
    { currency: 'JPY' },
    { jpyPerUsd: '100' },
    { rates: q.rates.slice(1) },
    { rates: q.rates.map((r) => ({ ...r, unitPrice: '0' })) },
    { rates: [...q.rates, q.rates[0]] },
  ])
    expect(quoteSchema.safeParse({ ...q, ...change }).success).toBe(false)
})
