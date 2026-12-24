import { checkNetwork } from './gateway'
import { isolatedChannel } from './launcher'
import { z } from 'zod'
import schema from '../../../specs/002-research-planning/contracts/plan-content.schema.json'
import { sdkOptions, usdLimit } from './claude'
import {
  PlanningError,
  identity,
  configSchema,
  type BeforeForward,
  type DeliveryFailure,
  type TransferReceipt,
  type Ticket,
  type Capability,
  contentSchema,
  type PlanningSignal,
  type Provider,
  type Quote,
} from '@research/planning'

export { mockProvider } from './mock'

export const unavailableReason =
  '尚无已验证的模型通道。可查看历史和编辑当前计划，无法发起新的生成。'

function disabled(): never {
  throw new PlanningError('PROVIDER_UNAVAILABLE', unavailableReason, 503)
}

export function plannerPrompt({ topic, objective, scope }: Quote['input']) {
  return JSON.stringify({ topic, objective, scope })
}

const terminal = z.object({
  type: z.literal('result'),
  subtype: z.string(),
  is_error: z.boolean().optional(),
  structured_output: z.unknown().optional(),
})

export function decodeResult(raw: unknown): PlanningSignal {
  const result = terminal.safeParse(raw)
  if (result.success) {
    const data = result.data
    if (data.subtype === 'error_max_budget_usd') return { kind: 'stop', reason: 'SDK_BUDGET' }
    if (data.subtype === 'error_max_turns') return { kind: 'stop', reason: 'TURN_LIMIT' }
    if (data.subtype === 'success' && data.is_error === false) {
      const parsed = contentSchema.safeParse(data.structured_output)
      if (parsed.success) return { kind: 'result', content: parsed.data }
    }
  }
  return { kind: 'failed', reason: 'INVALID_OUTPUT' }
}

// Only a trusted server integration may supply this boundary. The isolated
// process owns the SDK query. Every upstream attempt (including retries)
// must synchronously acquire clearance before leaving its gateway.
type Instance = {
  query(input: { prompt: string; options: ReturnType<typeof sdkOptions> }): AsyncIterable<unknown>
  close(): void
}

export interface IsolatedChannel {
  readonly id: string
  capabilities(): Capability
  prepare(
    context: ReturnType<typeof identity> & {
      forward: BeforeForward
      signal: AbortSignal
      complete?: TransferReceipt
      quote: Quote
    },
  ): Instance
  inspect: Provider['inspect']
}

const init = z.object({
  type: z.literal('system'),
  subtype: z.literal('init'),
  tools: z.tuple([z.literal('StructuredOutput')]),
  mcp_servers: z.array(z.unknown()).max(0).optional(),
})
// A tool request may be visible in the SDK transcript even when dontAsk
// prevented a permission callback. Only internal structure submission is valid.
const assistant = z.object({
  message: z.object({
    content: z.array(
      z.union([
        z.object({ type: z.enum(['text', 'thinking', 'redacted_thinking']) }),
        z.object({ type: z.literal('tool_use'), name: z.literal('StructuredOutput') }),
      ]),
    ),
  }),
})
const header = z.object({ type: z.string(), subtype: z.string().optional() })

export function createLocalProvider(channel?: IsolatedChannel): Provider {
  if (!channel)
    return {
      id: 'local-disabled',
      capabilities: () => ({ enabled: false, reason: unavailableReason }),
      generate: disabled,
      inspect: disabled,
    }
  const used = new Set<string>()
  function capabilities(): Capability {
    const cap = channel!.capabilities()
    if (!cap.enabled) return cap
    if (!configSchema.safeParse(cap.config).success)
      return { enabled: false, reason: unavailableReason }
    return cap
  }
  return {
    id: channel.id,
    capabilities,
    inspect(ticket, signal) {
      if (ticket.providerId !== channel.id) disabled()
      return channel.inspect(ticket, signal)
    },
    async *generate(ticket: Ticket, signal, check, complete) {
      const event = (value: PlanningSignal) => ({
        ...identity(ticket),
        signal: value,
        eventId: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      })
      const q = ticket.quote,
        cap = capabilities()
      if (used.has(ticket.attemptId)) throw Error('重复派发')
      used.add(ticket.attemptId)
      if (
        !cap.enabled ||
        ticket.providerId !== channel.id ||
        cap.config.model !== q.model ||
        cap.config.configVersion !== q.configVersion ||
        signal.aborted
      ) {
        yield event({ kind: 'failed', reason: 'NOT_SENT' })
        return
      }
      const controller = new AbortController()
      let instance: Instance | undefined
      let sent = false,
        blocked = false,
        denied = false,
        finished = false
      function close() {
        controller.abort()
        instance?.close()
        instance = undefined
      }
      function forward(estimate: number | null, callId?: string, failure?: DeliveryFailure) {
        if (blocked || finished || controller.signal.aborted || signal.aborted) return false
        if (!check(estimate, callId, failure)) {
          blocked = true
          controller.abort()
          return false
        }
        if (q.mode !== 'api_usage' || callId !== undefined) sent = true
        return true
      }
      signal.addEventListener('abort', close, { once: true })
      try {
        const options = sdkOptions(controller, q.model, q.softLimitJpy, q.jpyPerUsd, schema)
        const deny = options.canUseTool
        options.canUseTool = () => {
          denied = true
          return deny()
        }
        instance = channel.prepare({
          ...identity(ticket),
          quote: q,
          complete,
          forward,
          signal: controller.signal,
        })
        let initialized = false
        for await (const raw of instance.query({ prompt: plannerPrompt(q.input), options })) {
          if (signal.aborted || blocked || denied) break
          const message = header.safeParse(raw)
          if (
            !message.success ||
            (message.data.type === 'assistant' && !assistant.safeParse(raw).success)
          ) {
            denied = true
            break
          }
          if (message.data.type === 'system' && message.data.subtype === 'init') {
            if (initialized || !init.safeParse(raw).success) {
              denied = true
              break
            }
            initialized = true
          }
          if (message.data.type === 'result') {
            finished = true
            let result = decodeResult(raw)
            if (q.mode === 'api_usage' && result.kind === 'result') {
              const estimate = z
                .object({ total_cost_usd: z.number().nonnegative().optional() })
                .safeParse(raw)
              if (!estimate.success) result = { kind: 'stop', reason: 'MONITOR_LOST' }
              else if ((estimate.data.total_cost_usd ?? 0) >= usdLimit(q.softLimitJpy, q.jpyPerUsd))
                result = { kind: 'stop', reason: 'SDK_BUDGET' }
            }
            if (!sent || !initialized || controller.signal.aborted) {
              denied = true
              break
            }
            close()
            yield event(result)
            return
          }
        }
      } catch {
        // Disconnection is not proof of non-delivery.
      } finally {
        signal.removeEventListener('abort', close)
        close()
      }
      if (signal.aborted) return
      if (blocked && q.mode === 'api_usage') {
        yield event({ kind: 'failed', reason: sent ? 'INTERRUPTED' : 'NOT_SENT' })
        return
      }
      if (blocked) return
      yield event(
        !sent
          ? { kind: 'failed', reason: 'NOT_SENT' }
          : denied
            ? { kind: 'failed', reason: 'DENIED' }
            : { kind: 'unknown' },
      )
    },
  }
}

export const localProvider = createLocalProvider()

export async function configuredProvider(path = process.env.RESEARCH_OS_PLANNER_CONFIG) {
  const channel = isolatedChannel(path)
  if (channel.capabilities().enabled && !(await checkNetwork())) {
    return createLocalProvider({
      ...channel,
      capabilities: () => ({
        enabled: false,
        reason: '模型网络预检失败。请检查 HTTPS 代理和证书，重启服务后再获取报价。',
      }),
    })
  }
  return createLocalProvider(channel)
}

export { localResearch } from './research'
