import { sessionCache } from './sessions'
import { z } from 'zod'
import { toolSchema, type ResearchProvider } from '@research/planning'

const reply = z.object({
  query: z
    .object({
      pages: z
        .array(z.object({ title: z.string(), pageid: z.int().positive(), extract: z.string() }))
        .max(3),
    })
    .optional(),
  error: z.never().optional(),
})

export async function readPublic(response: Response) {
  if (!response.ok || !response.body) throw Error()
  const reader = response.body.getReader()
  let value = '',
    total = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.length
      if (total > 524288) throw Error()
      value += decoder.decode(next.value, { stream: true })
    }
    return JSON.parse(value + decoder.decode()) as unknown
  } finally {
    await reader.cancel()
  }
}

export const localResearch: ResearchProvider = {
  price: 0,
  sessions: sessionCache(),
  async search(tool, query, sources, signal) {
    toolSchema.parse(tool)
    if (tool === 'local') {
      const terms = query
        .toLocaleLowerCase()
        .split(/[\s，。？！、]+/)
        .filter(Boolean)
      return sources.filter((s) =>
        terms.some((term) => (s.title + s.text).toLocaleLowerCase().includes(term)),
      )
    }
    const base = 'https://' + tool + '.wikipedia.org'
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      generator: 'search',
      gsrsearch: query,
      gsrlimit: '3',
      prop: 'extracts',
      exintro: '1',
      explaintext: '1',
      exchars: '1600',
      exlimit: '3',
    })
    const response = await fetch(base + '/w/api.php?' + params.toString(), {
      credentials: 'omit',
      redirect: 'error',
      signal,
      headers: {
        'user-agent': 'ResearchOS/1.0 (https://github.com/enkaigaku/automated-agentic-system)',
      },
    })
    const answer = reply.parse(await readPublic(response))
    return (answer.query?.pages ?? [])
      .filter((p) => p.extract.trim())
      .map((p) => ({
        title: p.title,
        url: base + '/?curid=' + p.pageid,
        locator: '词条导语',
        text: p.extract,
      }))
  },
}
