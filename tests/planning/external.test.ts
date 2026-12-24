import { expect, it, vi } from 'vitest'
import { trial } from './trial'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { searchLearn } from '../../packages/agent-runtime/src/learn'

const url = 'https://learn.microsoft.com/azure/azure-functions/functions-overview'
function fake(endpoint = url, extra: unknown[] = [], tool = 'microsoft_docs_search') {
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
          ? { tools: [{ name: tool }] }
          : {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    results: [
                      { title: 'Azure', content: 'Functions', contentUrl: endpoint },
                      ...extra,
                    ],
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
  other.command(id, { op: 'revoke', runId: start.runId, round: 0 })
  await app.idle()
  expect(log.every((x) => x === 'initialize')).toBe(true)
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

it('009 AC-03 拒绝无效单条，保留同批合格片段', async () => {
  const signal = new AbortController().signal
  const extra = [
    { title: 'long', content: 'a'.repeat(5001), contentUrl: url },
    { title: 'a'.repeat(301), content: 'text', contentUrl: url },
    { contentUrl: 'http://example.org' },
  ]
  expect(
    await searchLearn('Azure Functions', signal, () => true, fake(url, extra).request),
  ).toMatchObject([{ url, text: 'Functions' }])
  const stub = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({
      query: {
        pages: [
          { pageid: 1, title: 'valid', extract: 'intro' },
          { pageid: 2, title: 'missing' },
          { pageid: 3, title: 'b'.repeat(301), extract: 'body' },
        ],
      },
    }),
  )
  try {
    expect(await localResearch.search('en', 'Tokyo', [], signal)).toMatchObject([
      { title: 'valid' },
    ])
  } finally {
    stub.mockRestore()
  }
})
it('009 AC-01 拒绝会话漂移、缺少指定工具、错误通知与多事件', async () => {
  const args = ['Azure Functions', new AbortController().signal, () => true] as const
  await expect(searchLearn(...args, fake(url, [], 'other').request)).rejects.toThrow()
  for (const [i, bad] of [
    [1, new Response(null, { status: 401 })],
    [1, new Response(null, { status: 403 })],
    [2, new Response(null, { status: 200 })],
    [2, new Response(null, { status: 202, headers: { 'mcp-session-id': 'changed' } })],
    [
      1,
      new Response('data: {}\n\ndata: {}\n', { headers: { 'Content-Type': 'text/event-stream' } }),
    ],
  ] as const) {
    const f = fake()
    let n = 0
    await expect(
      searchLearn(...args, (a, b) => (++n === i ? Promise.resolve(bad) : f.request(a, b))),
    ).rejects.toThrow()
    expect(n).toBe(i)
  }
})
it('009 AC-02 轮次过期、暂停、中断和非 MCP 撤销', async () => {
  const { id, start, db } = await trial()
  let now = Date.now()
  const app = researchService(db, { price: 0, search: () => new Promise(() => {}) }, () => now)
  const cmd = { round: 0, runId: start.runId }
  const revoke = { ...cmd, op: 'revoke' }
  app.command(id, { ...start, tool: 'learn', sources: [] })
  app.command(id, { ...cmd, op: 'pause' })
  app.command(id, { ...cmd, op: 'resume', consent: true })
  expect(() => app.command(id, revoke)).toThrow(/刷新/)
  now += 21000
  expect(app.read(id).runs[0].state).toBe('interrupted')
  expect(app.command(id, { ...revoke, round: 1 }).runs[0].state).toBe('revoked')
  const runId = crypto.randomUUID()
  app.command(id, { ...start, runId })
  expect(() => app.command(id, { ...revoke, runId })).toThrow(/非 MCP/)
})
