import type { SessionStore, SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import type { ResearchProvider } from '@research/planning'

// Keep only a cursor, never a transcript or external content. Bound the cache
// independently of the durable application checkpoints.
export function sessionCache(): NonNullable<ResearchProvider['sessions']> {
  const entries = new Map<string, SessionStoreEntry[]>()
  const store: Pick<SessionStore, 'append' | 'load'> = {
    append(key, rows) {
      if (!entries.has(key.sessionId) && entries.size >= 64) {
        const oldest = entries.keys().next()
        if (!oldest.done) entries.delete(oldest.value)
      }
      entries.set(key.sessionId, rows.slice(-1))
      return Promise.resolve()
    },
    load(key) {
      return Promise.resolve(entries.get(key.sessionId) ?? null)
    },
  }
  return sessionAdapter(store)
}

export function sessionAdapter(store: Pick<SessionStore, 'append' | 'load'>) {
  return {
    async save(projectKey: string, sessionId: string, uuid: string) {
      await store.append({ projectKey, sessionId }, [
        { type: 'research-checkpoint', uuid, projectKey },
      ])
    },
    async restore(projectKey: string, sessionId: string, uuid: string) {
      const entry = (await store.load({ projectKey, sessionId }))?.at(-1)
      return (
        entry?.type === 'research-checkpoint' &&
        entry.projectKey === projectKey &&
        entry.uuid === uuid
      )
    },
  }
}
