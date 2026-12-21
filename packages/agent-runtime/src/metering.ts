import { z } from 'zod'
import { apiCategories } from '@research/planning'

const count = z.int().nonnegative()
const fields = z.strictObject({
  input_tokens: count,
  output_tokens: count,
  cache_read_input_tokens: count,
  cache_creation_input_tokens: count,
  cache_creation: z
    .strictObject({ ephemeral_5m_input_tokens: count, ephemeral_1h_input_tokens: count })
    .nullish(),
  output_tokens_details: z.strictObject({ thinking_tokens: count }).nullish(),
  server_tool_use: z
    .strictObject({ web_search_requests: z.literal(0), web_fetch_requests: z.literal(0) })
    .nullish(),
  service_tier: z.literal('standard').nullish(),
  speed: z.literal('standard').nullish(),
  inference_geo: z.literal('global').nullish(),
})

export function meter(value: unknown) {
  const u = fields.parse(value)
  const short = u.cache_creation?.ephemeral_5m_input_tokens ?? 0
  const long = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
  if (
    short + long !== u.cache_creation_input_tokens ||
    (u.output_tokens_details?.thinking_tokens ?? 0) > u.output_tokens
  )
    throw Error('计量明细不符')
  const amounts = [u.input_tokens, u.output_tokens, u.cache_read_input_tokens, short, long]
  return apiCategories.map((category, i) => ({ category, units: amounts[i] }))
}

const json = z.record(z.string(), z.unknown())
const start = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_.:-]{1,160}$/),
  model: z.string(),
  type: z.literal('message'),
  usage: json,
  stop_reason: z.string().nullable(),
})
const frame = z.object({
  type: z.string(),
  message: z.unknown().optional(),
  delta: json.optional(),
  usage: json.optional(),
})

export async function parseResponse(
  response: Response,
  model: string,
  stream: boolean,
  watch: (usage: ReturnType<typeof meter>) => void,
) {
  const type = response.headers.get('content-type')?.split(';')[0].trim()
  if (!response.body || type !== (stream ? 'text/event-stream' : 'application/json'))
    throw Error('响应格式错误')
  let id = '',
    data: z.infer<typeof json> = {},
    final = false,
    stopped = false
  function begin(raw: unknown) {
    const m = start.parse(raw)
    if (id || m.model !== model || (stream && m.stop_reason !== null))
      throw Error('响应模型或标识不符')
    id = m.id
    data = m.usage
    final = !!m.stop_reason
    watch(meter(data))
  }
  function consume(line: string) {
    if (!line.startsWith('data:')) return
    const f = frame.parse(JSON.parse(line.slice(5)))
    if (f.type === 'ping') return
    if (stopped) throw Error('终局后收到数据')
    if (f.type === 'message_start') begin(f.message)
    else if (!id) throw Error('缺少开始事件')
    else if (f.type === 'message_delta') {
      if (final || !f.usage) throw Error('用量缺失')
      const previous = meter(data)
      data = { ...data, ...f.usage }
      const next = meter(data)
      if (next.some((v, i) => v.units < previous[i].units)) throw Error('累计用量倒退')
      watch(next)
      if (f.delta?.stop_reason) {
        if (typeof f.usage.output_tokens !== 'number') throw Error('终局用量缺失')
        final = true
      }
    } else if (f.type === 'message_stop') stopped = true
    else if (!['content_block_start', 'content_block_delta', 'content_block_stop'].includes(f.type))
      throw Error('无法识别响应')
  }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '',
    offset = 0,
    size = 0
  const reader = response.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 4 * 1024 * 1024) throw Error('响应过大')
      text += decoder.decode(value, { stream: true })
      if (stream) {
        let eol: number
        while ((eol = text.indexOf('\n', offset)) >= 0) {
          consume(text.slice(offset, eol))
          offset = eol + 1
        }
      }
    }
    text += decoder.decode()
    if (stream) consume(text.slice(offset))
    else begin(JSON.parse(text))
    if (!id || !final || (stream && !stopped)) throw Error('响应中断')
    return { text, id, usage: meter(data), type }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
