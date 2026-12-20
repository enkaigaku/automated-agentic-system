import { it, expect } from 'vitest'
import { createLocalProvider, type IsolatedChannel } from '../../packages/agent-runtime/src'
import { planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { create, tempDatabase } from '../database'
import { profile, acceptance, inputPlan } from './provider'

it.each(['success', 'limit', 'tools', 'lost', 'error', 'denied'] as const)(
  'T014 独立实例与转发许可 %s',
  async (scenario) => {
    const { db } = tempDatabase()
    const id = writeProject(db, create()).projectId
    let forwarded = 0,
      closed = 0
    const channel: IsolatedChannel = {
      id: 'isolated',
      capabilities: () => ({ enabled: true, config: profile }),
      prepare: ({ forward }) => ({
        async *query({ prompt, options }) {
          expect(prompt).not.toContain(id)
          expect(options.maxTurns).toBe(3)
          expect(options.maxBudgetUsd).toBe(0.2)
          await Promise.resolve()
          yield {
            type: 'system',
            subtype: 'init',
            tools: scenario === 'tools' ? ['Bash'] : ['StructuredOutput'],
            mcp_servers: [],
          }
          if (!forward(0)) return
          forwarded++
          if (scenario === 'denied') {
            await options.canUseTool()
            return
          }
          if (scenario === 'limit' || scenario === 'lost') {
            if (forward(scenario === 'lost' ? null : 30)) forwarded++
            if (forward(0)) forwarded++
          }
          yield {
            type: 'result',
            subtype: 'success',
            is_error: scenario === 'error',
            structured_output: inputPlan,
          }
        },
        close() {
          closed++
        },
      }),
      async *inspect() {
        yield await Promise.resolve(null)
      },
    }
    const service = planningService(db, createLocalProvider(channel), () => Date.UTC(2026, 11, 1))
    const q = quoteSchema.parse(
      service.write(id, crypto.randomUUID(), 'quote', service.read(id).basis),
    )
    const { requestId } = requestReceipt.parse(
      service.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId),
    )
    await service.run(id, requestId)
    await service.run(id, requestId)
    const result = service.request(id, requestId)
    expect(closed).toBe(1)
    expect(forwarded).toBe(scenario === 'tools' ? 0 : 1)
    expect(service.read(id).versions).toHaveLength(scenario === 'success' ? 1 : 0)
    expect(result.heldJpy).toBe(scenario === 'tools' ? 0 : 30)
    if (scenario === 'limit' || scenario === 'lost')
      expect(result.stop?.reason).toBe(scenario === 'limit' ? 'SOFT_LIMIT' : 'MONITOR_LOST')
    if (scenario === 'error' || scenario === 'denied') expect(result.result).toBe('failed')
  },
)
