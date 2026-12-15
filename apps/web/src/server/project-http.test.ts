import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import { decodeError, type Operation } from '@research/projects'
import { tempDatabase, input } from '../../../../tests/database'
import { projectResponse } from './project-http.server'

const spec = parse(
  readFileSync('specs/001-project-management/contracts/projects.openapi.yaml', 'utf8'),
)
const origin = 'http://127.0.0.1:3000'
const routes = {
  list: ['/projects', 'get'],
  create: ['/projects', 'post'],
  get: ['/projects/{projectId}', 'get'],
  update: ['/projects/{projectId}', 'put'],
  archive: ['/projects/{projectId}/archive', 'post'],
} as const
const ajv = new Ajv2020({ strict: false, validateFormats: false })
function validator(op: Operation, status: number) {
  const [path, method] = routes[op]
  const response = spec.paths[path][method].responses[status]
  const resolved = response.$ref
    ? spec.components.responses[response.$ref.split('/').pop()]
    : response
  return ajv.compile({
    ...resolved.content['application/json'].schema,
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
  for (const op of Object.keys(routes) as Operation[]) {
    const [path, method] = routes[op]
    for (const status of Object.keys(spec.paths[path][method].responses).map(Number)) {
      if (status === 200) continue
      const check = validator(op, status)
      for (const code of spec.components.schemas.Error.properties.code.enum) {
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
    const [path, method] = routes[op]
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
    const data = await response.json()
    expect(response.status).toBe(status)
    const check = validator(op, status)
    expect(check(data), JSON.stringify(check.errors)).toBe(true)
    if (status !== 200) expect(decodeError(op, status, data)?.code).toBe(data.code)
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
  expect(JSON.parse(logs.at(-1)![0])).toMatchObject({
    operation: 'create',
    projectId: expect.any(String),
    requestId: expect.any(String),
    result: 'OK',
    elapsedMs: expect.any(Number),
  })
})

test('五项操作、字段错误、重放、版本与归档冲突', async () => {
  const { call } = setup()
  for (const budgetInput of ['-1', '1.00', '50,00']) {
    const result = await call('create', 422, { ...input, name: '　', topic: '', budgetInput })
    expect(result.fields).toEqual({
      name: expect.any(String),
      topic: expect.any(String),
      budgetInput: expect.stringMatching(budgetInput === '-1' ? /金额应在/ : /整数.*分组/),
    })
  }
  const key = crypto.randomUUID()
  const receipt = await call('create', 200, input, undefined, key)
  const id = receipt.projectId
  expect(await call('create', 200, input, undefined, key)).toEqual(receipt)
  expect((await call('create', 409, { ...input, name: '其他' }, undefined, key)).code).toBe(
    'KEY_REUSED',
  )
  expect(await call('list', 200)).toMatchObject([{ id }])
  const update = { expectedVersion: 1, fields: input }
  await call('update', 200, update, id)
  expect((await call('archive', 409, { expectedVersion: 1 }, id)).code).toBe('VERSION_CONFLICT')
  await call('archive', 200, { expectedVersion: 2 }, id)
  expect((await call('update', 409, { ...update, expectedVersion: 3 }, id)).code).toBe('ARCHIVED')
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
  expect((await call('create', 503, input)).code).toBe('WRITE_FAILED')
  db.$client.close()
  expect((await call('list', 503)).code).toBe('READ_FAILED')
  expect((await call('create', 503, input)).code).toBe('RESULT_UNKNOWN')
})
