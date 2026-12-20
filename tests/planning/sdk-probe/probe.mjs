import { createServer } from 'node:http'
import { once } from 'node:events'
import { networkInterfaces } from 'node:os'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

assert.equal(process.env.PROBE_ISOLATED, '1')
assert.deepEqual(Object.keys(networkInterfaces()), ['lo'])
assert.equal(existsSync('/workspace'), false)
const { query } = await import('/sdk/sdk.mjs')
const { sdkOptions, sdkInstance } = await import('/claude.ts')
const { default: schema } = await import('/schema.json', { with: { type: 'json' } })
const plan = {
  questions: [
    {
      id: 'q',
      question: '何时比较？',
      tasks: [{ id: 't', action: '列明年份', method: '对照统计周期', materials: '两年原表' }],
    },
  ],
}
function respond(res, body, index, scenario) {
  const id = 'msg_mock_' + index
  const invalid = index === 1 && ['turn', 'multi'].includes(scenario)
  const content = {
    type: 'tool_use',
    id: 'toolu_mock_' + index,
    name: 'StructuredOutput',
    input: invalid ? { questions: [] } : plan,
  }
  const stop_reason = content.type === 'tool_use' ? 'tool_use' : 'end_turn'
  const usage = {
    input_tokens: 1400,
    output_tokens: 20,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  }
  const message = {
    id,
    type: 'message',
    role: 'assistant',
    model: body.model,
    content: [content],
    stop_reason,
    stop_sequence: null,
    usage,
  }
  if (!body.stream) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(message))
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_' + id })
  function send(type, data) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
  }
  send('message_start', {
    message: { ...message, content: [], stop_reason: null, usage: { ...usage, output_tokens: 0 } },
  })
  const tool = content.type === 'tool_use'
  send('content_block_start', {
    index: 0,
    content_block: tool ? { ...content, input: {} } : { type: 'text', text: '' },
  })
  send('content_block_delta', {
    index: 0,
    delta: tool
      ? { type: 'input_json_delta', partial_json: JSON.stringify(content.input) }
      : { type: 'text_delta', text: content.text },
  })
  send('content_block_stop', { index: 0 })
  send('message_delta', {
    delta: { stop_reason, stop_sequence: null },
    usage: { output_tokens: 20 },
  })
  send('message_stop', {})
  res.end()
}
async function probe(scenario) {
  const controller = new AbortController()
  const calls = []
  let accepted = 0,
    afterStop = 0,
    stopped = false,
    atStop = null
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (path !== '/v1/messages') {
      calls.push({ path })
      res.writeHead(404)
      res.end()
      return
    }
    const body = JSON.parse(Buffer.concat(chunks))
    calls.push({
      path,
      stream: body.stream,
      tools: body.tools?.map((x) => x.name),
      messages: body.messages?.length,
    })
    if (stopped) {
      afterStop++
      res.writeHead(403)
      res.end()
      return
    }
    if (scenario === 'retry' && calls.filter((x) => x.path === path).length === 1) {
      res.writeHead(500, { 'content-type': 'application/json', 'retry-after': '0' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'synthetic' } }))
      return
    }
    accepted++
    if (scenario === 'monitorLost') {
      atStop = accepted
      stopped = true
      controller.abort()
      res.end()
      return
    }
    respond(res, body, accepted, scenario)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const timer = setTimeout(() => controller.abort(), 17000)
  const instance = sdkInstance(query, server.address().port, 'synthetic-probe-only')
  const messages = []
  try {
    const options = sdkOptions(
      controller,
      'claude-sonnet-4-6',
      1,
      scenario === 'budget' ? '10000' : '1',
      schema,
    )
    const input = {
      prompt: JSON.stringify({ topic: '年份比较', objective: '测试', scope: '两年' }),
      options: { ...options, maxTurns: scenario === 'turn' ? 1 : options.maxTurns },
    }
    const q = instance.query(input)
    assert.throws(() => instance.query(input), /实例已使用/)
    for await (const message of q) {
      if (message.type === 'result')
        messages.push({
          type: message.subtype,
          valid:
            message.structured_output?.questions?.[0]?.id === 'q' && message.is_error === false,
        })
      if (message.type === 'system' && message.subtype === 'init')
        messages.push({ type: 'init', tools: message.tools })
      if (message.type === 'assistant') messages.push({ type: 'assistant' })
    }
  } catch (error) {
    messages.push({ type: controller.signal.aborted ? 'abort' : 'failure', error: error.name })
  } finally {
    instance.close()
    clearTimeout(timer)
    server.closeAllConnections()
    server.close()
  }
  const forwardedAfterStop = atStop === null ? 0 : accepted - atStop
  console.log(
    JSON.stringify({ scenario, calls, messages, accepted, afterStop, forwardedAfterStop }),
  )
  assert.equal(forwardedAfterStop, 0)
  assert.deepEqual(messages.find((x) => x.type === 'init')?.tools, ['StructuredOutput'])
  for (const call of calls) {
    assert.equal(call.path, '/v1/messages')
    assert.deepEqual(call.tools, ['StructuredOutput'])
  }
  assert.equal(accepted, scenario === 'multi' ? 2 : 1)
  if (scenario === 'monitorLost') {
    assert.equal(atStop, 1)
    assert.ok(controller.signal.aborted)
    assert.ok(!messages.some((x) => x.valid))
  } else if (scenario === 'turn' || scenario === 'budget') {
    const expected = scenario === 'turn' ? 'error_max_turns' : 'error_max_budget_usd'
    assert.ok(messages.some((x) => x.type === expected))
    assert.ok(!messages.some((x) => x.valid))
  } else {
    assert.ok(messages.some((x) => x.type === 'success' && x.valid))
    if (scenario === 'retry') assert.equal(calls.length, 2)
  }
}
for (const scenario of ['structure', 'multi', 'turn', 'budget', 'monitorLost', 'retry'])
  await probe(scenario)
