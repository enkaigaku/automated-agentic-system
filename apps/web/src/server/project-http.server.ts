import { randomUUID } from 'node:crypto'
import type { Database } from '@research/database'
import { id, ProjectError, type Operation } from '@research/projects'
import { runProject } from './projects.server'

function classify(error: unknown, op: Operation) {
  if (error instanceof ProjectError) return error
  if (op === 'list' || op === 'get') return new ProjectError('READ_FAILED', '读取失败，请重试。')
  // Failures raised inside an aborted SQLite statement roll back its transaction.
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  if (
    typeof code === 'string' &&
    (code.startsWith('SQLITE_CONSTRAINT') || code === 'SQLITE_READONLY' || code === 'SQLITE_BUSY')
  )
    return new ProjectError('WRITE_FAILED', '保存失败，请重试。')
  return new ProjectError('RESULT_UNKNOWN', '提交结果待核对，请按原请求重试。')
}

export async function projectResponse(
  db: Database,
  op: Operation,
  request: Request,
  target?: string,
) {
  const start = Date.now()
  const event = {
    operation: op,
    projectId: id.safeParse(target).data,
    requestId: randomUUID(),
    result: 'OK',
  }
  const headers = { 'cache-control': 'no-store' }
  try {
    const result = await runProject(db, op, request, target)
    if ('projectId' in result) event.projectId = result.projectId
    return Response.json(result, { headers })
  } catch (error) {
    const { code, message, fields, status } = classify(error, op)
    event.result = code
    return Response.json({ code, message, fields }, { status, headers })
  } finally {
    console.info(JSON.stringify({ ...event, elapsedMs: Date.now() - start }))
  }
}
