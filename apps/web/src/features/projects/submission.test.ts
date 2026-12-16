import { test, expect, vi, afterEach } from 'vitest'
import { clear, persist, recover } from './submission'

const command = {
  action: 'archive',
  key: crypto.randomUUID(),
  target: crypto.randomUUID(),
  body: { expectedVersion: 2 },
} as const
afterEach(() => {
  vi.unstubAllGlobals()
})
test('页面重开恢复原命令，旧回执不能清除新命令', () => {
  const data = new Map()
  vi.stubGlobal('sessionStorage', {
    getItem: data.get.bind(data),
    setItem: data.set.bind(data),
    removeItem: data.delete.bind(data),
  })
  expect(persist(command)).toBe(true)
  expect(recover()).toBeNull()
  expect(recover(command.target)).toEqual(command)
  clear({ ...command, key: crypto.randomUUID() })
  expect(recover(command.target)).toEqual(command)
  clear(command)
  expect(recover(command.target)).toBeNull()
})
test('浏览器不允许暂存时反馈失败', () => {
  vi.stubGlobal('sessionStorage', undefined)
  expect(persist(command)).toBe(false)
  expect(recover(command.target)).toBeNull()
})
