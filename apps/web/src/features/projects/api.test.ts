import { test, expect, vi, afterEach } from 'vitest'
import { submit, get } from './api'

const command = {
  action: 'archive',
  target: crypto.randomUUID(),
  key: crypto.randomUUID(),
  body: { expectedVersion: 1 },
} as const
afterEach(() => {
  vi.unstubAllGlobals()
})
test('网络中断、无效回执与明确失败分开处理', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(Error('timeout'))
    .mockResolvedValueOnce(new Response('not-json'))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ projectId: crypto.randomUUID(), committedVersion: 2 }))
    .mockResolvedValueOnce(Response.json({ projectId: command.target, committedVersion: 1 }))
    .mockResolvedValueOnce(
      Response.json({ code: 'RESULT_UNKNOWN', message: '待核对' }, { status: 503 }),
    )
    .mockResolvedValueOnce(
      Response.json({ code: 'WRITE_FAILED', message: '失败' }, { status: 503 }),
    )
    .mockRejectedValueOnce(Error('offline'))
  vi.stubGlobal('fetch', fetch)
  for (let i = 0; i < 6; i++)
    await expect(submit(command)).rejects.toMatchObject({ code: 'RESULT_UNKNOWN' })
  await expect(submit(command)).rejects.toMatchObject({ code: 'WRITE_FAILED' })
  await expect(get(command.target)).rejects.toMatchObject({ code: 'READ_FAILED' })
})
