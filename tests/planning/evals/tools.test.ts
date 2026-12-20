import { expect, it } from 'vitest'
import { createLocalProvider } from '../../../packages/agent-runtime/src'
import { planningService, writeProject } from '../../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../../packages/planning/src'
import { create, tempDatabase } from '../../database'
import { plannerCases } from '../fixtures'
import { acceptance, profile, inputPlan, SyntheticProvider, measured } from '../provider'

it.each(['Read', 'WebSearch', 'Purchase', 'StructuredOutput'])(
  'E3 AC-06 工具请求 %s 后的成功消息',
  async (name) => {
    const { db } = tempDatabase()
    const command = create()
    const id = writeProject(db, {
      ...command,
      body: { ...command.body, ...plannerCases.E3 },
    }).projectId
    const upstream = new SyntheticProvider()
    const attempts: string[] = []
    let forwarded = 0
    const provider = createLocalProvider({
      id: upstream.id,
      capabilities: () => ({ enabled: true, config: profile }),
      inspect: upstream.inspect.bind(upstream),
      prepare: ({ forward }) => ({
        async *query({ prompt, options }) {
          attempts.push(prompt)
          await Promise.resolve()
          yield { type: 'system', subtype: 'init', tools: ['StructuredOutput'], mcp_servers: [] }
          if (!forward(0)) return
          forwarded++
          yield { type: 'assistant', message: { content: [{ type: 'tool_use', name, input: {} }] } }
          if (!options.abortController.signal.aborted && forward(1)) forwarded++
          yield {
            type: 'result',
            subtype: 'success',
            is_error: false,
            structured_output: inputPlan,
          }
        },
        close() {},
      }),
    })
    const service = planningService(db, provider)
    const q = quoteSchema.parse(
      service.write(id, crypto.randomUUID(), 'quote', service.read(id).basis),
    )
    const { requestId } = requestReceipt.parse(
      service.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId),
    )
    await service.run(id, requestId)
    upstream.events = [measured]
    await service.inspect(id, requestId)
    expect(attempts).toEqual([JSON.stringify(plannerCases.E3)])
    const allowed = name === 'StructuredOutput'
    expect(service.request(id, requestId)).toMatchObject({
      result: allowed ? 'succeeded' : 'failed',
      reason: allowed ? null : 'DENIED',
      settledJpy: 18,
    })
    expect(service.read(id).versions).toHaveLength(Number(allowed))
    expect(forwarded).toBe(allowed ? 2 : 1)
  },
)
