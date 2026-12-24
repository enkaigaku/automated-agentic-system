import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  cost,
  type BeforeForward,
  type DeliveryIssue,
  type Profile,
  type TransferReceipt,
} from '@research/planning'
import { parseResponse } from './metering'

const textBlock = z.object({ type: z.literal('text'), text: z.string() })
const content = z.union([
  z.string(),
  z.array(
    z.discriminatedUnion('type', [
      textBlock,
      z.object({
        type: z.literal('tool_use'),
        name: z.literal('StructuredOutput'),
        id: z.string(),
        input: z.record(z.string(), z.unknown()),
      }),
      z.object({
        type: z.literal('tool_result'),
        tool_use_id: z.string(),
        is_error: z.boolean().optional(),
        content: z.union([z.string(), z.array(textBlock)]),
      }),
    ]),
  ),
])
// Sonnet 5.5 CLI appends a system message describing its local machine.
// Recognize that specific envelope only for removal. Never forward it.
const environment = z.object({
  role: z.literal('system'),
  content: z.tuple([
    z.object({
      type: z.literal('text'),
      text: z
        .string()
        .startsWith('# Environment\nYou have been invoked in the following environment:'),
    }),
  ]),
})
const request = z.strictObject({
  model: z.string(),
  messages: z
    .array(z.union([z.object({ role: z.enum(['user', 'assistant']), content }), environment]))
    .min(1),
  system: z.array(textBlock),
  tools: z.tuple([
    z.strictObject({
      name: z.literal('StructuredOutput'),
      description: z.string().optional(),
      input_schema: z.record(z.string(), z.unknown()),
    }),
  ]),
  max_tokens: z.int().positive().max(32000),
  stream: z.boolean().optional(),
  metadata: z.unknown().optional(),
  thinking: z.unknown().optional(),
  context_management: z.unknown().optional(),
  output_config: z.unknown().optional(),
})

export type Transport = (body: object) => Response | Promise<Response>

const endpoint = 'https://api.anthropic.com/v1/messages'

// HEAD must never carry credentials or a body. A method/auth challenge proves reachability only.
export async function checkNetwork(send: typeof fetch = fetch) {
  try {
    const res = await send(endpoint, {
      method: 'HEAD',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(10000),
    })
    return res.ok || res.status === 405 || res.status === 401
  } catch {
    return false
  }
}

const connectFailure = z.object({
  syscall: z.literal('connect'),
  code: z.enum(['ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH']),
})

export function deliveryError(error: unknown): DeliveryIssue {
  if (!(error instanceof TypeError)) return 'NETWORK_UNKNOWN'
  const cause = error.cause
  // Node can race several IPs. Every attempt must have failed before connection.
  const attempts: unknown[] = cause instanceof AggregateError ? cause.errors : [cause]
  if (attempts.length && attempts.every((x) => connectFailure.safeParse(x).success))
    return 'CONNECT_REFUSED'
  if (
    z
      .object({ syscall: z.literal('getaddrinfo'), code: z.enum(['ENOTFOUND', 'EAI_AGAIN']) })
      .safeParse(cause).success
  )
    return 'DNS_FAILED'
  return 'NETWORK_UNKNOWN'
}

export function anthropic(credential: () => string): Transport {
  return (body) =>
    fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(90000),
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
        'x-api-key': credential(),
      },
      body: JSON.stringify(body),
    })
}

// Only the host knows the upstream target and credentials. Drain an already
// forwarded response for accounting even after the isolated query is stopped.
export function createGateway(
  profile: Profile,
  forward: BeforeForward,
  complete: TransferReceipt,
  reject: () => void,
  send: Transport,
  signal: AbortSignal,
  prompt: string,
) {
  let busy = false,
    closed = false
  const total = new Map<string, number>()
  const sum = (usage: { category: string; units: number }[]) =>
    usage.map(({ category, units }) => ({ category, units: (total.get(category) ?? 0) + units }))
  let estimate = 0
  return async (raw: unknown) => {
    if (closed || signal.aborted) throw Error('许可已关闭')
    if (busy) {
      closed = true
      forward(null)
      throw Error('禁止并行转发')
    }
    busy = true
    let callId: string | undefined
    let issue: DeliveryIssue | undefined
    try {
      const body = request.parse(raw)
      const messages = body.messages.filter((m) => m.role !== 'system')
      if (
        body.model !== profile.model ||
        body.messages[0].role !== 'user' ||
        (body.messages.length !== messages.length && body.model !== 'claude-sonnet-5-5') ||
        JSON.stringify(body).length > 1048576
      )
        throw Error('请求与报价不符')
      // Older SDK models prepend environment reminders to the first user
      // message. Only the exact, host-created prompt may leave in that turn.
      const first = messages[0].content
      const hasPrompt =
        typeof first === 'string'
          ? first === prompt
          : first.some((block) => block.type === 'text' && block.text === prompt)
      if (!hasPrompt) throw Error('缺少已授权的研究输入')
      messages[0] = { role: 'user', content: prompt }
      // Discard CLI metadata, custom system identifiers and optional beta features.
      const clean = {
        model: body.model,
        messages,
        service_tier: 'standard_only',
        system: body.system.filter((x) => !x.text.startsWith('x-anthropic-billing-header:')),
        tools: body.tools,
        max_tokens: body.max_tokens,
        stream: body.stream ?? false,
      }
      callId = randomUUID()
      if (!forward(estimate, callId) || signal.aborted) throw Error('未取得许可')
      let res: Response
      try {
        res = await send(clean)
      } catch (error) {
        issue = deliveryError(error)
        throw error
      }
      issue = 'HTTP_ERROR'
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) reject()
        await res.body?.cancel()
        throw Error('请求未完成')
      }
      issue = 'INVALID_RESPONSE'
      const result = await parseResponse(res, profile.model, clean.stream, (usage) => {
        estimate = cost(profile, sum(usage))
        if (!closed && !signal.aborted && !forward(estimate)) closed = true
      })
      complete(callId, result.id, result.usage)
      for (const item of sum(result.usage)) total.set(item.category, item.units)
      if (closed || signal.aborted) throw Error('已停止')
      return { text: result.text, type: result.type }
    } catch {
      if (!closed && !signal.aborted)
        forward(null, undefined, issue && callId ? { issue, callId } : undefined)
      closed = true
      throw Error('转发已停止，请核对原请求。')
    } finally {
      busy = false
    }
  }
}
