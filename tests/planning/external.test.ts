import { expect, it } from 'vitest'
import { trial } from './trial'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { searchLearn } from '../../packages/agent-runtime/src/learn'

const url = 'https://learn.microsoft.com/azure/azure-functions/functions-overview'
function fake(endpoint = url) {
  const log: string[] = []
  const request: typeof fetch = async (target, options) => {
    expect(target).toBe('https://learn.microsoft.com/api/mcp')
    expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', method: 'POST' })
    const body: unknown = await new Response(options?.body).json()
    if (
      !body ||
      typeof body !== 'object' ||
      !('method' in body) ||
      typeof body.method !== 'string' ||
      !('params' in body)
    )
      throw Error()
    const { method, params } = body
    const id = 'id' in body ? body.id : undefined
    expect(new Headers(options?.headers).get('mcp-session-id')).toBe(id === 1 ? null : 'sample')
    log.push(method)
    if (!id) return new Response(null, { status: 202 })
    if (id === 3)
      expect(params).toEqual({
        name: 'microsoft_docs_search',
        arguments: { query: 'Azure Functions' },
      })
    const result =
      id === 1
        ? { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
        : id === 2
          ? { tools: [{ name: 'microsoft_docs_search' }] }
          : {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    results: [{ title: 'Azure', content: 'Functions', contentUrl: endpoint }],
                  }),
                },
              ],
            }
    return new Response('data: ' + JSON.stringify({ result, id, jsonrpc: '2.0' }) + '\n\n', {
      headers: {
        'Content-Type': 'text/event-stream',
        ...(id === 1 ? { 'mcp-session-id': 'sample' } : {}),
      },
    })
  }
  return { log, request }
}
it('009 AC-01 MCP 严格限制工具、地址和结果', async () => {
  const { request, log } = fake()
  const args = ['Azure Functions', new AbortController().signal, () => true] as const
  expect(await searchLearn(...args, request)).toMatchObject([{ url, text: 'Functions' }])
  expect(log).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call'])
  for (const bad of [
    'https://example.org',
    'https://evil@learn.microsoft.com/',
    'http://learn.microsoft.com/',
  ])
    await expect(searchLearn(...args, fake(bad).request)).rejects.toThrow()
  for (const body of ['x'.repeat(524289), 'data: {"id":1,"method":"ping"}'])
    await expect(searchLearn(...args, () => Promise.resolve(new Response(body)))).rejects.toThrow()
})
it('009 AC-02 跨连接撤销后不发送下一条消息', async () => {
  const { db, open, id, start } = await trial()
  const other = researchService(open(), localResearch)
  const { request, log } = fake()
  const app = researchService(db, {
    price: 0,
    search: (_tool, query, _sources, signal, allowed) =>
      searchLearn(query, signal, allowed ?? (() => false), request),
  })
  app.command(id, { ...start, sources: [], tool: 'learn' })
  other.command(id, { op: 'revoke', runId: start.runId })
  await app.idle()
  expect(log).toEqual(['initialize'])
  expect(other.read(id).runs[0]).toMatchObject({ state: 'revoked', records: [] })
})
it('009 AC-03 服务断线保存前序来源和任务', async () => {
  const { db, id, start } = await trial()
  const app = researchService(db, {
    price: 0,
    search: (_t, q, _s, signal, allowed) =>
      searchLearn(
        q,
        signal,
        allowed ?? (() => false),
        q === 'Azure Functions' ? fake().request : () => Promise.reject(Error()),
      ),
  })
  app.command(id, { ...start, sources: [], tool: 'learn', queries: ['Azure Functions', 'Other'] })
  await app.idle()
  expect(app.read(id).runs[0]).toMatchObject({
    state: 'partial',
    records: [{ url, task: 'table' }],
    calls: 2,
  })
})
