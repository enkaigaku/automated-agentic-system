import { it, expect } from 'vitest'
import { InMemorySessionStore } from '@anthropic-ai/claude-agent-sdk'
import { sessionAdapter } from './sessions'

it('007 AC-02 SDK 会话可用、错误项目和已丢失', async () => {
  const store = new InMemorySessionStore()
  const adapter = sessionAdapter(store)
  const p = crypto.randomUUID(),
    s = crypto.randomUUID(),
    e = crypto.randomUUID()
  await adapter.save(p, s, e)
  expect(await adapter.restore(p, s, e)).toBe(true)
  expect(await adapter.restore('another', s, e)).toBe(false)
  await store.delete({ projectKey: p, sessionId: s })
  expect(await adapter.restore(p, s, e)).toBe(false)
})
