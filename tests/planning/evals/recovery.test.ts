import { expect, it } from 'vitest'
import { createLocalProvider, type IsolatedChannel } from '../../../packages/agent-runtime/src'
import { planningService, writeProject } from '../../../packages/database/src'
import { quoteSchema, requestReceipt, type BeforeForward } from '../../../packages/planning/src'
import { tempDatabase, create } from '../../database'
import { SyntheticProvider, acceptance, billing, bill, inputPlan, profile } from '../provider'
import { apiProfile, units } from '../api-profile'
import { plannerCases } from '../fixtures'

const init = { type: 'system', subtype: 'init', tools: ['StructuredOutput'], mcp_servers: [] }
const result = { kind: 'result' as const, content: inputPlan }
const now = Date.UTC(2026, 11, 1)
function setup(prepare: IsolatedChannel['prepare'], api = false) {
  const { db, open } = tempDatabase()
  const c = create()
  const id = writeProject(db, { ...c, body: { ...c.body, budgetInput: '100' } }).projectId
  const upstream = new SyntheticProvider()
  upstream.config = api ? apiProfile : billing('JPY', String(plannerCases.E5.limit))
  const local = createLocalProvider({
    id: upstream.id,
    capabilities: () => upstream.capabilities(),
    prepare,
    inspect: upstream.inspect.bind(upstream),
  })
  const service = planningService(db, local, () => now)
  const reopened = planningService(open(), local, () => now)
  const view = () => reopened.read(id)
  const quote = () =>
    quoteSchema.parse(service.write(id, crypto.randomUUID(), 'quote', view().basis))
  const q = quote()
  const key = crypto.randomUUID()
  const authorize = (accepted: boolean) =>
    requestReceipt.parse(
      service.write(id, key, 'authorize', { ...acceptance, acceptOverrun: accepted }, q.quoteId),
    )
  return { service, reopened, view, quote, authorize, q, id, upstream }
}

it.each(['empty', 'duplicate', 'false-success', 'missing'])(
  'E4 AC-06/11/12 结构与恢复 %s',
  async (scenario) => {
    let queries = 0
    const { service, reopened, view, authorize, id, upstream } = setup(({ forward }) => ({
      async *query() {
        queries++
        await Promise.resolve()
        yield init
        if (!forward(0) || scenario === 'missing') return
        yield {
          type: 'result',
          subtype: 'success',
          is_error: scenario === 'false-success',
          structured_output:
            scenario === 'empty'
              ? plannerCases.E4[0]
              : scenario === 'duplicate'
                ? plannerCases.E4[1]
                : inputPlan,
        }
      },
      close() {},
    }))
    const { requestId } = authorize(true)
    await service.run(id, requestId)
    expect(view().versions).toHaveLength(0)
    expect(view().requests[0]).toMatchObject({
      result: scenario === 'missing' ? 'unknown' : 'failed',
      heldJpy: 60,
    })
    await reopened.run(id, requestId)
    upstream.events = [bill('8'), result, bill('8')]
    await reopened.inspect(id, requestId)
    await reopened.inspect(id, requestId)
    expect(view().versions).toHaveLength(Number(scenario === 'missing'))
    expect(view().budget).toMatchObject({ reservedJpy: 0, settledJpy: 8, availableJpy: 92 })
    expect(queries).toBe(1)
  },
)

const [first, equal, over] = plannerCases.E5.estimates
const [below, above] = plannerCases.E5.actual
it.each([
  { estimate: equal, reason: 'SOFT_LIMIT', paid: below },
  { estimate: over, reason: 'SOFT_LIMIT', paid: below },
  { estimate: over, reason: 'SOFT_LIMIT', paid: above },
  { estimate: null, reason: 'MONITOR_LOST', paid: below },
  { estimate: first, reason: 'SDK_BUDGET', paid: below },
])('E5 AC-23/24 停止 $reason 估算 $estimate 账单 $paid', async ({ estimate, reason, paid }) => {
  let queries = 0,
    inFlight = 0,
    forwarded = 0
  let gate: BeforeForward | undefined
  const { service, reopened, view, quote, authorize, q, id, upstream } = setup(({ forward }) => ({
    async *query() {
      queries++
      gate = forward
      await Promise.resolve()
      yield init
      if (forward(first)) {
        forwarded++
        inFlight++
      }
      if (reason === 'SDK_BUDGET') yield { type: 'result', subtype: 'error_max_budget_usd' }
      else if (forward(estimate)) forwarded++
    },
    close() {},
  }))
  expect(() => authorize(false)).toThrow()
  expect(view().budget.reservedJpy).toBe(0)
  const receipt = authorize(true)
  const rid = receipt.requestId
  expect(view().budget.reservedJpy).toBe(60)
  await service.run(id, rid)
  expect(gate?.(0)).toBe(false)
  expect({ queries, inFlight, forwarded }).toEqual({ queries: 1, inFlight: 1, forwarded: 1 })
  const stop = { at: new Date(now).toISOString(), reason, estimateJpy: estimate ?? first }
  expect(view().requests[0]).toMatchObject({
    stop,
    heldJpy: 60,
    settledJpy: null,
    result: 'unknown',
  })
  expect(view().budget).toMatchObject({ settledJpy: 0, availableJpy: 40 })
  expect(authorize(true)).toEqual(receipt)
  await reopened.run(id, rid)
  upstream.events = [
    { kind: 'stop', reason: 'TIMEOUT' },
    result,
    bill(String(paid)),
    bill(String(paid)),
  ]
  await reopened.inspect(id, rid)
  await reopened.inspect(id, rid)
  expect(view().requests[0]).toMatchObject({
    stop,
    heldJpy: 0,
    settledJpy: paid,
    result: 'stopped',
    overrunJpy: Math.max(paid - 60, 0),
  })
  expect(view().budget.availableJpy).toBe(100 - paid)
  expect(view().versions).toHaveLength(0)
  expect(() => reopened.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId)).toThrow(
    /已处理/,
  )
  upstream.config = structuredClone(profile)
  expect(quote().softLimitJpy).toBe(30)
  expect(queries).toBe(1)
  expect(view().requests).toHaveLength(1)
})

it.each(['sdk-estimate', 'sdk-budget', 'denied'])(
  '002A E3/E5 API %s 阻断生成，按实际用量结算',
  async (scenario) => {
    const { service, id, authorize, view } = setup(
      ({ forward, complete }) => ({
        async *query() {
          yield await Promise.resolve(init)
          const call = crypto.randomUUID()
          if (!forward(0, call)) return
          complete?.(call, 'msg_e5', units(100, 3))
          if (scenario === 'denied')
            yield { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read' }] } }
          yield {
            type: 'result',
            subtype: scenario === 'sdk-budget' ? 'error_max_budget_usd' : 'success',
            is_error: false,
            total_cost_usd: 0.5,
            structured_output: inputPlan,
          }
        },
        close() {},
      }),
      true,
    )
    const { requestId } = authorize(true)
    await service.run(id, requestId)
    expect(service.request(id, requestId)).toMatchObject({
      result: scenario === 'denied' ? 'failed' : 'stopped',
      settledJpy: 2,
      heldJpy: 0,
    })
    expect(view().versions).toHaveLength(0)
  },
)
