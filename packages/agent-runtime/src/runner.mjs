// Executed only inside the empty Bubblewrap filesystem. No upstream credential.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { networkInterfaces } from 'node:os'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, accessSync, constants } from 'node:fs'
import { query } from '/sdk/sdk.mjs'
import { sdkOptions, sdkInstance } from '/claude.ts'

accessSync('/bin/claude', constants.X_OK)
if (
  JSON.parse(readFileSync('/sdk/package.json', 'utf8')).version !== '0.3.352' ||
  Object.keys(networkInterfaces()).join() !== 'lo' ||
  existsSync('/workspace') ||
  !existsSync('/bin/claude') ||
  typeof query !== 'function'
)
  process.exit(2)
if (process.argv[2] === 'check') process.exit(0)
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
async function read() {
  const { done, value } = await lines.next()
  if (done) throw Error('closed')
  return JSON.parse(value)
}
function send(kind, value) {
  process.stdout.write(JSON.stringify({ kind, value }) + '\n')
}
const { prompt, model, limit, rate, schema } = await read()
const token = randomUUID()
const controller = new AbortController()
let active = false
const server = createServer(async (req, res) => {
  try {
    if (
      active ||
      req.method !== 'POST' ||
      !['/v1/messages', '/v1/messages?beta=true'].includes(req.url) ||
      req.headers['x-api-key'] !== token
    )
      throw Error('denied')
    active = true
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 1048576) throw Error('size')
      chunks.push(chunk)
    }
    send('request', JSON.parse(Buffer.concat(chunks)))
    const reply = await read()
    res.writeHead(200, { 'content-type': reply.type })
    res.end(reply.text)
    active = false
  } catch {
    controller.abort()
    res.destroy()
    send('denied', null)
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const instance = sdkInstance(query, server.address().port, token)
try {
  const options = sdkOptions(controller, model, limit, rate, schema)
  for await (const event of instance.query({ prompt, options })) {
    if (controller.signal.aborted) break
    if (event.type === 'result') {
      const { type, subtype, is_error, structured_output, total_cost_usd } = event
      send('event', { type, subtype, is_error, structured_output, total_cost_usd })
    } else if (event.type === 'system' && event.subtype === 'init') {
      const { type, subtype, tools, mcp_servers } = event
      send('event', { type, subtype, tools, mcp_servers })
    } else if (event.type === 'assistant') {
      send('event', {
        type: event.type,
        message: { content: event.message.content.map(({ type, name }) => ({ type, name })) },
      })
    }
  }
} finally {
  instance.close()
  server.closeAllConnections()
  server.close()
  process.stdin.destroy()
}
