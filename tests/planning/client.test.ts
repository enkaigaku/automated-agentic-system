import { afterEach, it, expect, vi } from 'vitest'
import { recover, persist, clear } from '../../apps/web/src/features/planning/pending'
import { send, read, readRequest } from '../../apps/web/src/features/planning/api'

const id = crypto.randomUUID(),
  key = crypto.randomUUID(),
  target = crypto.randomUUID()
const cmd = { id, key, op: 'revoke' as const, target }
afterEach(() => {
  vi.unstubAllGlobals()
})
it('T017 不复用其他项目或其他提交的暂存，禁用存储可以报告', () => {
  const map = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    setItem: (k: string, v: string) => map.set(k, v),
    getItem: (k: string) => map.get(k),
    removeItem: (k: string) => map.delete(k),
  })
  expect(persist(cmd)).toBe(true)
  expect(recover(id)).toEqual(cmd)
  expect(recover(target)).toBeNull()
  clear({ ...cmd, key: crypto.randomUUID() })
  expect(recover(id)).toEqual(cmd)
  clear(cmd)
  expect(recover(id)).toBeNull()
  vi.stubGlobal('sessionStorage', undefined)
  expect(persist(cmd)).toBe(false)
})
it('T017 写入后的错误回执一律待核对，读取错误不会重发写请求', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(() => Response.json({ key, projectId: id, requestId: id }))
  vi.stubGlobal('fetch', fetch)
  await expect(send(cmd)).rejects.toMatchObject({ code: 'RESULT_UNKNOWN' })
  await expect(read(id)).rejects.toMatchObject({ code: 'READ_FAILED' })
  await expect(readRequest(id, target)).rejects.toMatchObject({ code: 'READ_FAILED' })
  expect(fetch).toHaveBeenCalledTimes(3)
})
