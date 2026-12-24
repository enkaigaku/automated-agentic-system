import { searchLearn } from './learn'
import { boundedText } from './public-response'
import { sessionCache } from './sessions'
import { z } from 'zod'
import { sourceSchema, toolSchema, type ResearchProvider } from '@research/planning'

const page = z.object({ title: z.string(), pageid: z.int().positive(), extract: z.string() })
const reply = z.object({
  query: z
    .object({
      pages: z.array(z.unknown()).max(3),
    })
    .optional(),
  error: z.never().optional(),
})

export async function readPublic(response: Response) {
  return JSON.parse(await boundedText(response)) as unknown
}

export const localResearch: ResearchProvider = {
  price: 0,
  sessions: sessionCache(),
  async search(tool, query, sources, signal, allowed) {
    if (tool === 'learn') {
      if (!allowed) throw Error()
      return searchLearn(query, signal, allowed)
    }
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
    const pages = answer.query?.pages ?? []
    const accepted = pages.flatMap((raw) => {
      const item = page.safeParse(raw)
      if (!item.success) return []
      const p = item.data
      const source = sourceSchema.safeParse({
        title: p.title,
        url: base + '/?curid=' + p.pageid,
        locator: '词条导语',
        text: p.extract,
      })
      return source.success ? [source.data] : []
    })
    if (pages.length && !accepted.length) throw Error()
    return accepted
  },
}
