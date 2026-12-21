import { it, expect } from 'vitest'
import { join } from 'node:path'
import { existsSync, writeFileSync } from 'node:fs'
import { createLocalProvider } from '../../packages/agent-runtime/src'
import { isolatedChannel } from '../../packages/agent-runtime/src/launcher'
import { apiProfile } from './api-profile'
import { inputPlan, acceptance } from './provider'
import { plannerCases } from './fixtures'
import { planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { tempDatabase, create } from '../database'

const sonnet = 'claude-sonnet-5-5'

// Emit one frame per read so the abort observer can tell whether the gateway
// stopped before message_stop, independently of the final ledger balance.
function response(
  model: string,
  input: number,
  initial: number,
  output: number,
  cut: boolean,
  observe: (frame: string) => void,
) {
  const frames = [
    {
      type: 'message_start',
      message: {
        id: 'msg_001',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: input,
          output_tokens: initial,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      },
    },
    {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_001', name: 'StructuredOutput', input: {} },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(inputPlan) },
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use', stop_sequence: null },
      usage: { output_tokens: output },
    },
    ...(cut ? [] : [{ type: 'message_stop' }]),
  ]
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const frame = frames.shift()
        if (!frame) return controller.close()
        observe(frame.type)
        controller.enqueue(
          new TextEncoder().encode(
            'event: ' + frame.type + '\ndata: ' + JSON.stringify(frame) + '\n\n',
          ),
        )
      },
    },
    { highWaterMark: 0 },
  )
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
}

type Scenario = {
  name: string
  model: string
  limit: number
  input: number
  initial: number
  output: number
  cut?: boolean
  settled: number | null
  stop?: { frame: string; estimate: number; reason: string }
}

const delta = (estimate: number) => ({ frame: 'message_delta', estimate, reason: 'SOFT_LIMIT' })
// E2 counters only. The stream and StructuredOutput are synthetic.
const e2 = { model: sonnet, input: 851, initial: 24, output: 1511 }
const boundary = { model: sonnet, limit: 100, initial: 3, output: 32000 }
const scenarios: Scenario[] = [
  ...['claude-sonnet-4-6', sonnet].map((model) => ({
    name: 'AC-04',
    model,
    limit: 61,
    input: 100,
    initial: 3,
    output: 20,
    settled: 3,
  })),
  { ...e2, name: 'E5 E2 用量对照', limit: 100, settled: 3 },
  {
    ...e2,
    name: 'E5 首帧停止后收齐用量',
    limit: 1,
    settled: 3,
    stop: { frame: 'message_start', estimate: 1, reason: 'SOFT_LIMIT' },
  },
  {
    ...e2,
    name: 'E5 首帧停止后断流',
    limit: 1,
    cut: true,
    settled: null,
    stop: { frame: 'message_start', estimate: 1, reason: 'SOFT_LIMIT' },
  },
  {
    ...e2,
    name: 'E5 终局缺失',
    cut: true,
    limit: 100,
    settled: null,
    stop: { frame: 'message_delta', estimate: 3, reason: 'MONITOR_LOST' },
  },
  { ...boundary, name: 'E5 低于阈值', input: 170000, settled: 99 },
  { ...boundary, name: 'E5 达到阈值', input: 172000, settled: 100, stop: delta(100) },
  { ...boundary, name: 'E5 超额', input: 200000, settled: 108, stop: delta(108) },
  { ...boundary, name: 'E5 超额后断流', cut: true, input: 200000, settled: null, stop: delta(108) },
]

it.each(scenarios)(
  '002A $name $model 生产隔离实例只能经宿主转发，真实 SDK 连接合成上游',
  async ({ model, limit, input, initial, output, cut = false, settled, stop }) => {
    const bundle = process.env.RESEARCH_TEST_BUNDLE
    if (bundle) expect(existsSync(join(bundle, 'zod/src'))).toBe(false)
    const { db, dir, open } = tempDatabase()
    const project = create()
    const { topic, objective, scope } = plannerCases.E2
    const { projectId: id } = writeProject(db, {
      ...project,
      body: { ...project.body, topic, objective, scope, budgetInput: '100' },
    })
    const config = join(dir, 'config.json'),
      keyFile = join(dir, 'secret')
    const secret = 'synthetic-probe-test-only'
    writeFileSync(keyFile, secret, { mode: 0o600 })
    const quoted = limit === 1 ? [1000, 400, 0, 0, 0] : [32000, 60000, 0, 0, 0]
    const rates =
      limit === 61
        ? apiProfile.rates
        : apiProfile.rates.map((r, i) => ({
            ...r,
            unitPrice: ['2', '10', '0.10', '2.50', '4'][i],
            quotedUnits: quoted[i],
          }))
    writeFileSync(
      config,
      JSON.stringify({
        keyFile,
        sdk: '0.3.352',
        approval: 'isolated-evaluation',
        profile: { ...apiProfile, model, rates },
      }),
      { mode: 0o600 },
    )
    const sent: object[] = []
    let lastFrame = ''
    const channel = isolatedChannel(
      config,
      (body) => {
        sent.push(body)
        return response(model, input, initial, output, cut, (frame) => {
          lastFrame = frame
        })
      },
      bundle,
    )
    const aborts: unknown[] = []
    const provider = createLocalProvider({
      ...channel,
      prepare(ctx) {
        const instance = channel.prepare(ctx)
        ctx.signal.addEventListener(
          'abort',
          () => {
            const state = app.request(id, ctx.requestId)
            const pending = db.$client
              .prepare('SELECT 1 FROM planning_transfers WHERE usage IS NULL')
              .all()
            aborts.push({
              frame: lastFrame,
              stop: state.stop,
              held: state.heldJpy,
              settled: state.settledJpy,
              inFlight: pending.length,
              retry: ctx.forward(0, crypto.randomUUID()),
            })
          },
          { once: true },
        )
        return instance
      },
    })
    const app = planningService(db, provider)
    const cap = provider.capabilities()
    if (!cap.enabled && !process.env.RESEARCH_REQUIRE_ISOLATION) {
      expect(cap.reason).toContain('隔离')
      expect(() => app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis)).toThrow()
      expect(sent).toHaveLength(0)
      return
    }
    expect(cap.enabled).toBe(true)
    const quote = quoteSchema.parse(app.write(id, crypto.randomUUID(), 'quote', app.read(id).basis))
    expect(quote.softLimitJpy).toBe(limit)
    expect(sent).toHaveLength(0)
    const { requestId: rid } = requestReceipt.parse(
      app.write(id, crypto.randomUUID(), 'authorize', acceptance, quote.quoteId),
    )
    await app.run(id, rid)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      model,
      tools: [{ name: 'StructuredOutput' }],
      messages: [{ role: 'user' }],
    })
    expect(JSON.stringify(sent)).not.toContain('# Environment')
    if (model === sonnet) expect(sent[0]).toMatchObject({ max_tokens: 32000 })
    expect(JSON.stringify(sent)).not.toContain(secret)
    expect(JSON.stringify(sent)).not.toContain(id)
    expect(JSON.stringify(app.read(id))).not.toContain(secret)
    const state = app.request(id, rid)
    if (stop) {
      expect(state.stop).toMatchObject({
        reason: stop.reason,
        estimateJpy: stop.estimate,
      })
      expect(Date.parse(state.stop?.at ?? '')).toBeGreaterThan(0)
      expect(aborts).toEqual([
        {
          frame: stop.frame,
          stop: state.stop,
          held: limit,
          settled: null,
          inFlight: 1,
          retry: false,
        },
      ])
    } else expect(state.stop).toBeNull()
    expect(state).toMatchObject({
      result: stop ? 'stopped' : 'succeeded',
      settledJpy: settled,
      heldJpy: settled === null ? limit : 0,
      billing: settled === null ? 'pending' : 'settled',
      overrunJpy: settled === null ? null : Math.max(0, settled - limit),
    })
    const before = app.read(id)
    expect(before.versions).toHaveLength(stop ? 0 : 1)
    expect(before.budget.shortfallJpy).toBe(Math.max(0, (settled ?? 0) - 100))
    db.$client.close()
    const reopened = planningService(open(), provider)
    await reopened.run(id, rid)
    await reopened.inspect(id, rid)
    await reopened.inspect(id, rid)
    expect(reopened.request(id, rid)).toEqual(state)
    expect(reopened.read(id).versions).toEqual(before.versions)
    expect(reopened.read(id).budget).toEqual(before.budget)
    if (cut) {
      expect(before.budget.blockedBy).toContain('UNKNOWN')
      if (limit === 1) {
        expect(before.budget.availableJpy).toBe(99)
        const next = quoteSchema.parse(
          reopened.write(id, crypto.randomUUID(), 'quote', before.basis),
        )
        expect(() =>
          reopened.write(id, crypto.randomUUID(), 'authorize', acceptance, next.quoteId),
        ).toThrow('请先核对原请求')
      }
    }
    expect(sent).toHaveLength(1)
  },
  60000,
)
