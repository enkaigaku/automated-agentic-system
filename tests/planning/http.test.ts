import { readFileSync } from 'node:fs'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import { expect, it } from 'vitest'
import { planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt, overviewSchema } from '../../packages/planning/src'
import { planningResponse } from '../../apps/web/src/server/planning-http.server'
import content from '../../specs/002-research-planning/contracts/plan-content.schema.json'
import { configuredProvider } from '../../packages/agent-runtime/src'
import { apiProfile } from './api-profile'
import { SyntheticProvider, acceptance, inputPlan } from './provider'
import { tempDatabase, create } from '../database'

const origin = 'http://127.0.0.1:3000'
const ajv = new Ajv2020({ strict: false, validateFormats: false })
ajv.addSchema(content, 'plan-content.schema.json')
const spec: unknown = parse(
  readFileSync('specs/002-research-planning/contracts/planning.openapi.yaml', 'utf8'),
)
if (!spec || typeof spec !== 'object') throw Error('OpenAPI')
const document = spec
function setup() {
  const { db } = tempDatabase()
  const provider = new SyntheticProvider()
  const service = planningService(db, provider, () => Date.UTC(2026, 11, 1))
  const id = writeProject(db, create()).projectId
  const other = writeProject(db, create()).projectId
  const base = '/api/projects/' + id + '/planning'
  async function send(
    method: string,
    path: string,
    body?: unknown,
    key: string = crypto.randomUUID(),
    headers: Record<string, string> = {},
  ) {
    const req = new Request(origin + path, {
      method,
      headers: { origin, 'content-type': 'application/json', 'idempotency-key': key, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return planningResponse(service, req)
  }
  async function valid(
    method: string,
    suffix: string,
    status: number,
    body?: unknown,
    key?: string,
  ) {
    const path = base + suffix
    const res = await send(method, path, body, key)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.status).toBe(status)
    const route = path
      .replace(id, '{projectId}')
      .replace(/quotes\/[0-9a-f-]{36}/, 'quotes/{quoteId}')
      .replace(/requests\/[0-9a-f-]{36}/, 'requests/{requestId}')
      .replaceAll('/', '~1')
    const check = ajv.compile({
      ...document,
      $ref:
        '#/paths/' +
        route +
        '/' +
        method.toLowerCase() +
        '/responses/' +
        status +
        '/content/application~1json/schema',
    })
    const value: unknown = await res.json()
    expect(check(value), ajv.errorsText(check.errors)).toBe(true)
    return value
  }
  return { db, id, base, service, provider, valid, other, send }
}
it('T016 九个同源操作与 OpenAPI 响应一致，授权重放不重复调用', async () => {
  const { id, service, provider, valid } = setup()
  const read = async () => overviewSchema.parse(await valid('GET', '', 200))
  const quote = async () =>
    '/quotes/' +
    quoteSchema.parse(await valid('POST', '/quotes', 201, (await read()).basis)).quoteId
  await valid('POST', (await quote()) + '/decline', 200)
  const first = requestReceipt.parse(
    await valid('POST', (await quote()) + '/authorize', 202, acceptance),
  )
  await valid('POST', '/requests/' + first.requestId + '/revoke', 200)
  const url = (await quote()) + '/authorize',
    key = crypto.randomUUID()
  const receipt = requestReceipt.parse(await valid('POST', url, 202, acceptance, key))
  await service.run(id, receipt.requestId)
  expect(await valid('POST', url, 202, acceptance, key)).toEqual(receipt)
  expect(provider.calls).toBe(1)
  const target = '/requests/' + receipt.requestId
  await valid('GET', target, 200)
  await valid('POST', target + '/reconcile', 202)
  await valid('POST', '/versions/save', 200, { basis: (await read()).basis, content: inputPlan })
  await valid('POST', '/versions/confirm', 200, (await read()).basis)
})
it('T016 跨源、伪造账单、越权路径、过大或多余正文均拒绝', async () => {
  const { id, base, service, provider, send, other } = setup(),
    basis = service.read(id).basis
  const path = base + '/quotes'
  const invalidHeaders: Record<string, string>[] = [
    { origin: 'https://other' },
    { host: 'evil' },
    { 'content-type': 'text/plain' },
    { 'idempotency-key': 'x' },
  ]
  for (const headers of invalidHeaders) {
    expect((await send('POST', path, basis, undefined, headers)).status).toBe(400)
  }
  expect((await send('GET', base + '?inject=1')).status).toBe(400)
  expect((await send('POST', base + '/events', { invoice: 0 })).status).toBe(404)
  expect((await send('POST', path, { ...basis, price: 0 })).status).toBe(422)
  expect((await send('POST', path, 'a'.repeat(1024 * 1024))).status).toBe(400)
  const q = quoteSchema.parse(await (await send('POST', path, basis)).json())
  const quote = path + '/' + q.quoteId
  expect((await send('POST', quote + '/decline', {})).status).toBe(400)
  expect((await send('POST', quote.replace(id, other) + '/authorize', acceptance)).status).toBe(404)
  expect(
    (await send('POST', quote + '/authorize', { ...acceptance, acceptOverrun: false })).status,
  ).toBe(422)
  expect(provider.calls).toBe(0)
})

it('AC-13 已提交的授权回执无法解析时保留待核对状态，不误报回滚', async () => {
  const { db, id, service, base, send } = setup()
  const quote = quoteSchema.parse(
    service.write(id, crypto.randomUUID(), 'quote', service.read(id).basis),
  )
  const path = base + '/quotes/' + quote.quoteId + '/authorize'
  const key = crypto.randomUUID()
  const original = requestReceipt.parse(await (await send('POST', path, acceptance, key)).json())
  db.$client.prepare("UPDATE planning_receipts SET response='{}' WHERE key=?").run(key)
  const replay = await send('POST', path, acceptance, key)
  expect(replay.status).toBe(503)
  expect(await replay.json()).toMatchObject({ code: 'RESULT_UNKNOWN' })
  expect(service.read(id).requests.map((r) => r.requestId)).toEqual([original.requestId])
  expect(service.read(id).budget.reservedJpy).toBe(30)
})

it('002A AC-01/03 直接请求报价也检查配置，禁用原因不回显路径', async () => {
  const { valid, provider, send, service, base, id } = setup()
  const path = '/invalid/synthetic-secret-marker'
  const disabled = await configuredProvider(path)
  provider.capabilities = () => disabled.capabilities()
  const overview = overviewSchema.parse(await valid('GET', '', 200))
  expect(overview.availability.enabled).toBe(false)
  expect(JSON.stringify(overview)).not.toContain(path)
  const rejected = await send('POST', base + '/quotes', overview.basis)
  expect(rejected.status).toBe(503)
  expect(await rejected.json()).toMatchObject({ code: 'PROVIDER_UNAVAILABLE' })
  provider.capabilities = () => ({ enabled: true, config: apiProfile })
  const q = quoteSchema.parse(await valid('POST', '/quotes', 201, overview.basis))
  expect(q).toMatchObject({ mode: 'api_usage', softLimitJpy: 61 })
  await valid('POST', '/quotes/' + q.quoteId + '/decline', 200)
  expect(provider.calls).toBe(0)
  expect(service.read(id).budget.reservedJpy).toBe(0)
})
