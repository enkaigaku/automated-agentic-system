import { getProject, listProjects, writeProject, type Database } from '@research/database'
import { commandSchema, id, ProjectError, type Operation } from '@research/projects'

function invalid(): never {
  throw new ProjectError('BAD_REQUEST', '请求格式有误，请检查项目资料。')
}

export async function runProject(db: Database, op: Operation, request: Request, target?: string) {
  const url = new URL(request.url)
  const read = op === 'list' || op === 'get'
  const host = request.headers.get('host') ?? url.host
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) invalid()
  if (!read && request.headers.get('origin') !== 'http://' + host) invalid()
  if (op !== 'list' && op !== 'create' && !id.safeParse(target).success) invalid()
  if (op !== 'list' && url.searchParams.size) invalid()
  if (op === 'get' && target) return getProject(db, target)
  if (op === 'list') {
    const archive = url.searchParams.get('archived') ?? 'false'
    if (
      !['false', 'true'].includes(archive) ||
      url.searchParams.size > 1 ||
      [...url.searchParams.keys()].some((key) => key !== 'archived')
    )
      invalid()
    return listProjects(db, archive === 'true')
  }
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') invalid()
  const body: unknown = await request.json().catch(invalid)
  const result = commandSchema.safeParse({
    action: op,
    key: request.headers.get('idempotency-key'),
    body,
    ...(target ? { target } : {}),
  })
  if (!result.success) invalid()
  return writeProject(db, result.data)
}
