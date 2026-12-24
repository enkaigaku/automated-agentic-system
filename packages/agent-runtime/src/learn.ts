import { z } from 'zod'
import { sourceSchema } from '@research/planning'
import { boundedText } from './public-response'

const version = '2025-06-18'
const name = 'microsoft_docs_search'
const chunks = z.object({ results: z.array(z.unknown()).max(10) })
const chunk = z.object({
  title: z.string(),
  content: z.string(),
  contentUrl: z.url().refine((s) => new URL(s).origin === 'https://learn.microsoft.com'),
})

export async function searchLearn(
  query: string,
  signal: AbortSignal,
  allowed: () => boolean,
  request = fetch,
) {
  let session: string | undefined
  async function rpc(method: string, params: unknown, id?: number): Promise<unknown> {
    signal.throwIfAborted()
    if (!allowed()) throw Error()
    const response = await request('https://learn.microsoft.com/api/mcp', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      signal,
      headers: {
        ...(session ? { 'mcp-session-id': session } : {}),
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': version,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })
    if (response.redirected) throw Error()
    const issued = response.headers.get('mcp-session-id')
    if (issued !== null) {
      if (id === 1)
        session = z
          .string()
          .regex(/^[!-~]{1,512}$/)
          .parse(issued)
      else if (issued !== session) throw Error()
    }
    if (id === undefined) {
      await response.body?.cancel()
      if (response.status !== 202) throw Error()
      return
    }
    const raw = await boundedText(response)
    const mime = response.headers.get('content-type')?.split(';')[0].trim()
    let value = raw
    if (mime === 'text/event-stream') {
      const events = raw.trim().split(/\r?\n\r?\n/)
      if (events.length !== 1) throw Error()
      value = events[0]
        .split(/\r?\n/)
        .filter((x) => x.startsWith('data:'))
        .map((x) => x.slice(5))
        .join('\n')
    } else if (mime !== 'application/json') throw Error()
    return z
      .strictObject({ jsonrpc: z.literal('2.0'), id: z.literal(id), result: z.unknown() })
      .parse(JSON.parse(value)).result
  }
  z.object({
    protocolVersion: z.literal(version),
    capabilities: z.object({ tools: z.object({}) }),
  }).parse(
    await rpc(
      'initialize',
      {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: 'ResearchOS', version: '0.9' },
      },
      1,
    ),
  )
  await rpc('notifications/initialized', {})
  const catalog = z
    .object({ tools: z.array(z.object({ name: z.string() })).max(100) })
    .parse(await rpc('tools/list', {}, 2))
  if (!catalog.tools.some((t) => t.name === name)) throw Error()
  const result = z
    .object({
      isError: z.literal(false).optional(),
      content: z.tuple([z.object({ type: z.literal('text'), text: z.string() })]),
    })
    .parse(await rpc('tools/call', { name, arguments: { query } }, 3))
  const { results } = chunks.parse(JSON.parse(result.content[0].text))
  const accepted = results.flatMap((value) => {
    const item = chunk.safeParse(value)
    if (!item.success) return []
    const { title, content, contentUrl } = item.data
    const source = sourceSchema.safeParse({
      title,
      url: contentUrl,
      text: content,
      locator: 'Microsoft Learn · ' + title.slice(0, 260),
    })
    return source.success ? [source.data] : []
  })
  if (results.length && !accepted.length) throw Error()
  return accepted
}
