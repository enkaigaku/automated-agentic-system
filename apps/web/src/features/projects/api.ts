import {
  decodeError,
  ProjectError,
  projectSchema,
  summarySchema,
  receiptSchema,
  type Command,
  type Operation,
} from '@research/projects'
import { z } from 'zod'

async function request<T>(
  operation: Operation,
  url: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
) {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) })
    const body: unknown = await response.json()
    if (response.status === 200) return schema.parse(body)
    throw decodeError(operation, response.status, body) ?? new Error('无法识别的 API 响应')
  } catch (error) {
    if (error instanceof ProjectError) throw error
    if (operation === 'get' || operation === 'list')
      throw new ProjectError('READ_FAILED', '暂时无法读取，请重试。')
    throw new ProjectError('RESULT_UNKNOWN', '提交结果待核对，请按原请求重试。')
  }
}

export function list(archived: boolean) {
  return request('list', '/api/projects?archived=' + archived, summarySchema.array())
}

export function get(id: string) {
  return request('get', '/api/projects/' + encodeURIComponent(id), projectSchema)
}

export async function submit(command: Command) {
  const target = command.action === 'create' ? '' : '/' + command.target
  const suffix = command.action === 'archive' ? '/archive' : ''
  const receipt = await request(command.action, '/api/projects' + target + suffix, receiptSchema, {
    method: command.action === 'update' ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': command.key },
    body: JSON.stringify(command.body),
  })
  const matches =
    command.action === 'create'
      ? receipt.committedVersion === 1
      : receipt.projectId === command.target &&
        receipt.committedVersion === command.body.expectedVersion + 1
  if (!matches) throw new ProjectError('RESULT_UNKNOWN', '回执与提交内容不符，请核对。')
  return receipt
}
