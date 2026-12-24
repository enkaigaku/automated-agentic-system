import { z } from 'zod'
import {
  PlanningError,
  basisSchema,
  planBasisSchema,
  editSchema,
  acceptanceSchema,
} from '@research/planning'
import type { createPlanningWorker } from './planning-worker.server'

type Service = Pick<ReturnType<typeof createPlanningWorker>, 'read' | 'write' | 'request'>
const jsonHeaders = { 'Cache-Control': 'no-store' }
const maxBytes = 1024 * 1024
const bad = () => new PlanningError('BAD_REQUEST', '请求格式有误。', 400)
const missing = () => new PlanningError('NOT_FOUND', '找不到规划资源。', 404)

export async function payload(request: Request, required: boolean) {
  if (
    required &&
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  )
    throw bad()
  const limit = required ? maxBytes : 0
  if (Number(request.headers.get('content-length')) > limit) throw bad()
  const reader = request.body?.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0,
    body = ''
  try {
    while (reader) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > limit) {
        void reader.cancel()
        throw bad()
      }
      body += decoder.decode(chunk.value, { stream: true })
    }
    if (!required) return undefined
    const data: unknown = JSON.parse(body + decoder.decode())
    return data
  } catch {
    throw bad()
  }
}

function parsePath(url: URL, method: string) {
  const match = /^\/api\/projects\/([^/]+)\/planning(?:\/(.*))?$/.exec(url.pathname)
  if (!match) throw missing()
  const [, id, suffix = ''] = match
  if (!z.uuid().safeParse(id).success) throw bad()
  if (method === 'GET' && !suffix) return { id, op: 'read' as const }
  const [group, target, action, ...rest] = suffix.split('/')
  if (rest.length) throw missing()
  if (method === 'POST') {
    if (suffix === 'quotes') return { id, op: 'quote' as const }
    if (suffix === 'versions/save') return { id, op: 'save' as const }
    if (suffix === 'versions/confirm') return { id, op: 'confirm' as const }
  }
  if (group === 'requests' || group === 'quotes') {
    if (!z.uuid().safeParse(target).success) throw bad()
    if (group === 'requests' && method === 'GET' && action === undefined)
      return { id, op: 'request' as const, target }
    if (
      method === 'POST' &&
      ((group === 'quotes' && (action === 'authorize' || action === 'decline')) ||
        (group === 'requests' && (action === 'reconcile' || action === 'revoke')))
    )
      return { id, op: action, target } as const
  }
  throw missing()
}

async function run(service: Service, request: Request) {
  const url = new URL(request.url)
  const host = request.headers.get('host') ?? url.host
  if (
    !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
    url.host !== host ||
    url.protocol !== 'http:' ||
    url.searchParams.size
  )
    throw bad()
  const { id, op, target } = parsePath(url, request.method)
  if (op === 'read') return Response.json(service.read(id), { headers: jsonHeaders })
  if (op === 'request') return Response.json(service.request(id, target), { headers: jsonHeaders })
  if (request.headers.get('origin') !== url.origin) throw bad()
  const key = z.uuid().safeParse(request.headers.get('idempotency-key'))
  if (!key.success) throw bad()
  const schema = {
    quote: basisSchema,
    confirm: planBasisSchema,
    save: editSchema,
    authorize: acceptanceSchema,
    decline: null,
    revoke: null,
    reconcile: null,
  }[op]
  const body = await payload(request, !!schema)
  if (schema) {
    const parsed = schema.safeParse(body)
    if (!parsed.success)
      throw new PlanningError(
        op === 'authorize' ? 'RISK_NOT_ACCEPTED' : 'INVALID_FIELDS',
        op === 'authorize' ? '请明确接受可能超支的风险。' : '请检查规划资料。',
        422,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join('.') || 'body',
          message: '字段无效',
        })),
      )
  }
  const result = service.write(id, key.data, op, body, target)
  const status = op === 'quote' ? 201 : op === 'authorize' || op === 'reconcile' ? 202 : 200
  return Response.json(result, { status, headers: jsonHeaders })
}

export async function planningResponse(service: Service, request: Request) {
  try {
    return await run(service, request)
  } catch (error) {
    const dbCode = error instanceof Error && 'code' in error ? error.code : null
    const rolledBack =
      typeof dbCode === 'string' && /^SQLITE_(CONSTRAINT|READONLY|BUSY)/.test(dbCode)
    const failure =
      error instanceof PlanningError
        ? error
        : request.method === 'GET'
          ? new PlanningError('READ_FAILED', '读取失败，请重试。', 503)
          : rolledBack
            ? new PlanningError('WRITE_FAILED', '写入失败，请重试。', 503)
            : new PlanningError('RESULT_UNKNOWN', '提交结果待核对，请使用原请求。', 503)
    const { code, message, fields, status } = failure
    return Response.json({ code, message, fields }, { status, headers: jsonHeaders })
  }
}
