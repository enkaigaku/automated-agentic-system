import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import { z } from 'zod'
import { decodeError, receiptSchema, type Operation } from '@research/projects'
import { tempDatabase, input } from '../../../../tests/database'
import { projectResponse } from './project-http.server'

// Validate the parts of OpenAPI that this test navigates. Preserve the full
// components map so Ajv can still follow every $ref in the original schemas.
const record = z.record(z.string(), z.unknown())
const spec = z
  .object({
    paths: z.record(z.string(), record),
    components: z.looseObject({
      responses: record,
      schemas: record,
    }),
  })
  .parse(
    parse(readFileSync('specs/001-project-management/contracts/projects.openapi.yaml', 'utf8')),
  )
const codes = z
  .object({
    properties: z.object({ code: z.object({ enum: z.array(z.string()) }) }),
  })
  .parse(spec.components.schemas.Error).properties.code.enum
const origin = 'http://127.0.0.1:3000'
const routes = new Map<Operation, [string, string]>([
  ['list', ['/projects', 'get']],
  ['create', ['/projects', 'post']],
  ['get', ['/projects/{projectId}', 'get']],
  ['update', ['/projects/{projectId}', 'put']],
  ['archive', ['/projects/{projectId}/archive', 'post']],
])
const ajv = new Ajv2020({ strict: false, validateFormats: false })
function responses(op: Operation) {
  const [path, method] = routes.get(op)!
  return z.object({ responses: z.record(z.string(), record) }).parse(spec.paths[path][method])
    .responses
}
function validator(op: Operation, status: number) {
  const response = responses(op)[status]
  const resolved =
    typeof response.$ref === 'string'
      ? spec.components.responses[response.$ref.split('/').at(-1)!]
      : response
  const json = z
    .object({ content: z.object({ 'application/json': z.object({ schema: record }) }) })
    .parse(resolved)
  return ajv.compile({
    ...json.content['application/json'].schema,
    components: spec.components,
  })
}
beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

test('OpenAPI 全部错误响应的状态和错误码与浏览器一致', () => {
  let valid = 0,
    invalid = 0
  for (const op of routes.keys()) {
    for (const status of Object.keys(responses(op)).map(Number)) {
      if (status === 200) continue
      const check = validator(op, status)
      for (const code of codes) {
        const body = {
          code,
          message: '错误',
          ...(code === 'INVALID_FIELDS' ? { fields: { name: '必填' } } : {}),
        }
        const allowed = check(body)
        expect(!!decodeError(op, status, body), [op, status, code].join('/')).toBe(allowed)
        if (allowed) valid++
        else invalid++
      }
    }
  }
  expect([valid, invalid]).toEqual([25, 137])
  for (const fields of [undefined, {}, { name: '' }, { unexpected: '!' }]) {
    const body = { code: 'INVALID_FIELDS', message: '错误', fields }
    expect(decodeError('create', 422, body)).toBeUndefined()
    expect(validator('create', 422)(body)).toBe(false)
  }
})

function setup() {
  const { db } = tempDatabase()
  async function call(
    op: Operation,
    status: number,
    body?: unknown,
    target?: string,
    key: string = crypto.randomUUID(),
    headers: Record<string, string> = {},
    query = '',
  ) {
    const [path, method] = routes.get(op)!
    const request = new Request(
      origin + '/api' + path.replace('{projectId}', target ?? '') + query,
      {
        method,
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          ...(key ? { 'Idempotency-Key': key } : {}),
          ...headers,
        },
      },
    )
    const response = await projectResponse(db, op, request, target)
    const data: unknown = await response.json()
    expect(response.status).toBe(status)
    const check = validator(op, status)
    expect(check(data), JSON.stringify(check.errors)).toBe(true)
    if (status !== 200) {
      const error = decodeError(op, status, data)
      expect(error).toBeDefined()
      expect(data).toMatchObject({ code: error?.code })
    }
    return data
  }
  return { db, call }
}

test('请求结构、同源、路径、查询、幂等键和脱敏日志', async () => {
  const { call } = setup()
  await call('list', 400, undefined, undefined, undefined, {}, '?archived=bad')
  await call('list', 400, undefined, undefined, undefined, { Host: 'example.org' })
  await call('get', 400, undefined, input.topic)
  await call('get', 404, undefined, crypto.randomUUID())
  await call('create', 400, input, undefined, '')
  await call('create', 400, input, undefined, 'invalid')
  await call('create', 400, input, undefined, undefined, { Origin: 'http://example.org' })
  await call('create', 400, input, undefined, undefined, { 'Content-Type': 'text/plain' })
  for (const bad of ['{', {}, { ...input, version: 1 }, { ...input, budgetInput: 100 }])
    await call('create', 400, bad)
  await call('update', 400, { expectedVersion: 0, fields: input }, crypto.randomUUID())
  await call('archive', 400, { expectedVersion: 1, fields: input }, crypto.randomUUID())
  expect(await call('list', 200)).toEqual([])
  await call('create', 200, input)
  const logs = vi.mocked(console.info).mock.calls
  expect(JSON.stringify(logs)).not.toContain(input.topic)
  const last = z.string().parse(logs.at(-1)?.[0])
  const event = z.object({
    operation: z.literal('create'),
    projectId: z.uuid(),
    requestId: z.uuid(),
    result: z.literal('OK'),
    elapsedMs: z.number(),
  })
  expect(event.safeParse(JSON.parse(last)).success).toBe(true)
})

test('五项操作、字段错误、重放、版本与归档冲突', async () => {
  const { call } = setup()
  for (const budgetInput of ['-1', '1.00', '50,00']) {
    const result = await call('create', 422, { ...input, name: '　', topic: '', budgetInput })
    const fields = decodeError('create', 422, result)?.fields
    expect(fields?.name).toBe('请填写项目名称')
    expect(fields?.topic).toBe('请填写研究主题')
    expect(fields?.budgetInput).toMatch(budgetInput === '-1' ? /金额应在/ : /整数.*分组/)
  }
  const key = crypto.randomUUID()
  const receipt = receiptSchema.parse(await call('create', 200, input, undefined, key))
  const id = receipt.projectId
  expect(await call('create', 200, input, undefined, key)).toEqual(receipt)
  expect(await call('create', 409, { ...input, name: '其他' }, undefined, key)).toMatchObject({
    code: 'KEY_REUSED',
  })
  expect(await call('list', 200)).toMatchObject([{ id }])
  const update = { expectedVersion: 1, fields: input }
  await call('update', 200, update, id)
  expect(await call('archive', 409, { expectedVersion: 1 }, id)).toMatchObject({
    code: 'VERSION_CONFLICT',
  })
  await call('archive', 200, { expectedVersion: 2 }, id)
  expect(await call('update', 409, { ...update, expectedVersion: 3 }, id)).toMatchObject({
    code: 'ARCHIVED',
  })
  expect(await call('get', 200, undefined, id)).toMatchObject({
    version: 3,
    readyForPlanning: false,
  })
})
test('存储故障分类', async () => {
  const { db, call } = setup()
  db.$client.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON project_receipts BEGIN SELECT RAISE(ABORT,'injected'); END",
  )
  expect(await call('create', 503, input)).toMatchObject({ code: 'WRITE_FAILED' })
  db.$client.close()
  expect(await call('list', 503)).toMatchObject({ code: 'READ_FAILED' })
  expect(await call('create', 503, input)).toMatchObject({ code: 'RESULT_UNKNOWN' })
})
