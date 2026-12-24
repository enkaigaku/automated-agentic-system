import '@tanstack/react-start/server-only'
import { z } from 'zod'
import { researchService } from '@research/database'
import { localResearch } from '@research/agent-runtime'
import { ResearchError, researchCommand, PlanningError } from '@research/planning'
import { database, mockDevelopment } from './database.server'
import { payload } from './planning-http.server'

const app = researchService(database, localResearch)
const headers = { 'cache-control': 'no-store' }

export async function researchResponse(req: Request, id: string) {
  const url = new URL(req.url)
  if (
    url.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    (req.headers.get('host') ?? url.host) !== url.host ||
    !z.uuid().safeParse(id).success ||
    url.search ||
    (req.method !== 'GET' && req.headers.get('origin') !== url.origin)
  )
    return new Response(null, { status: 403 })
  try {
    if (req.method === 'GET') return Response.json(app.read(id), { headers })
    const cmd = researchCommand.safeParse(await payload(req, true))
    if (!cmd.success) throw new ResearchError('请检查资料、任务和授权')
    if (mockDevelopment && cmd.data.op === 'start' && cmd.data.tool !== 'local')
      throw new ResearchError('模拟工作区仅允许本地摘录')
    return Response.json(app.command(id, cmd.data), { headers })
  } catch (e) {
    if (e instanceof PlanningError)
      return Response.json({ message: e.message }, { status: e.status, headers })
    return Response.json(
      { message: e instanceof ResearchError ? e.message : '请求未完成，请刷新核对运行记录。' },
      { status: e instanceof ResearchError ? 409 : 500, headers },
    )
  }
}
