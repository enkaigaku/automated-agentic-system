import { expect, it, vi } from 'vitest'
import { checkNetwork, deliveryError } from '../../packages/agent-runtime/src/gateway'

it('AC-L1 固定地址匿名预检，重定向、限流、异常和超时拒绝启用', async () => {
  const head = vi.fn(() => Promise.resolve(new Response(null, { status: 405 })))
  expect(await checkNetwork(head)).toBe(true)
  expect(head).toHaveBeenCalledWith('https://api.anthropic.com/v1/messages', {
    method: 'HEAD',
    credentials: 'omit',
    redirect: 'error',
    signal: expect.any(AbortSignal) as unknown,
  })
  for (const status of [301, 403, 407, 429, 500])
    expect(await checkNetwork(() => Promise.resolve(new Response(null, { status })))).toBe(false)
  expect(await checkNetwork(() => Promise.reject(Error('private')))).toBe(false)
})
it('AC-L2 只认明确的连接前失败，保留其他未知费用', () => {
  const err = (code: string, syscall: string) =>
    new TypeError('fetch failed', { cause: Object.assign(Error(), { code, syscall }) })
  expect(deliveryError(err('ECONNREFUSED', 'connect'))).toBe('CONNECT_REFUSED')
  expect(deliveryError(err('ENOTFOUND', 'getaddrinfo'))).toBe('DNS_FAILED')
  const aggregate = (other: string) =>
    new TypeError('fetch failed', {
      cause: new AggregateError([
        err('ECONNREFUSED', 'connect').cause,
        err(other, 'connect').cause,
      ]),
    })
  expect(deliveryError(aggregate('ENETUNREACH'))).toBe('CONNECT_REFUSED')
  expect(deliveryError(aggregate('ETIMEDOUT'))).toBe('NETWORK_UNKNOWN')
  for (const e of [
    err('ECONNRESET', 'read'),
    err('ETIMEDOUT', 'connect'),
    err('ECONNREFUSED', 'write'),
    new Error('ECONNREFUSED'),
  ])
    expect(deliveryError(e)).toBe('NETWORK_UNKNOWN')
})
