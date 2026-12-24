import type { Run } from './research'

type RecordItem = Run['records'][number]

export type Evidence = RecordItem & { hits: RecordItem[]; origin: string | null; copy: boolean }

function canonical(raw: string) {
  const url = new URL(raw)
  url.hash = ''
  return url.href
}

// Resolve only explicit source links. A cycle or contradictory parent anywhere
// along the path disqualifies the whole path from independent support.
export function library(records: Run['records']) {
  const parents = new Map<string, Set<string>>()
  for (const r of records) {
    const key = canonical(r.url)
    const set = parents.get(key) ?? new Set<string>()
    set.add(canonical(r.original ?? r.url))
    parents.set(key, set)
  }
  function resolve(source: string) {
    const seen = new Set<string>()
    let key = source
    while (!seen.has(key)) {
      seen.add(key)
      const candidates = parents.get(key)
      if (!candidates) return key
      if (candidates.size !== 1) return null
      const [next] = candidates
      if (next === key) return key
      key = next
    }
    return null
  }
  const index = new Map<string, Evidence>()
  const origins = new Set<string>()
  for (const r of records) {
    const url = canonical(r.url)
    const key = JSON.stringify([url, r.locator, r.text])
    const existing = index.get(key)
    if (existing) {
      existing.hits.push(r)
      continue
    }
    const origin = resolve(url)
    if (origin) origins.add(origin)
    index.set(key, { ...r, hits: [r], origin, copy: url !== origin })
  }
  return { items: [...index.values()], count: origins.size }
}
