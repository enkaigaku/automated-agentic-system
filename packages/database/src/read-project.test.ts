import { test, expect, vi, afterEach } from 'vitest'
import { create, input, tempDatabase } from '../../../tests/database'
import { writeProject, getProject, listProjects, openDatabase } from './index'

afterEach(() => {
  vi.restoreAllMocks()
})

test.each([
  [1002, ['b', 'a']],
  [1001, ['a', 'b']],
] as const)('AC-04 重启保持排序，时钟 %i', (time, order) => {
  const { db, open } = tempDatabase()
  db.$client.exec(
    "INSERT INTO projects(id,name,topic,created_at,updated_at,version) VALUES ('b','同名','主题',1000,1000,1),('a','同名','主题',1001,1001,1)",
  )
  const clock = vi.spyOn(Date, 'now').mockReturnValue(time)
  writeProject(db, {
    action: 'update',
    target: 'b',
    key: crypto.randomUUID(),
    body: { expectedVersion: 1, fields: input },
  })
  clock.mockRestore()
  const saved = listProjects(db, false)
  expect(saved.map((p) => p.id)).toEqual(order)
  expect(getProject(db, 'a').version).toBe(1)
  db.$client.close()
  const reopened = open()
  expect(listProjects(reopened, false)).toEqual(saved)
  expect(getProject(reopened, 'b')).toMatchObject({
    version: 2,
    readyForPlanning: true,
    budgetJpy: 5000,
    updatedAt: new Date(time).toISOString(),
  })
})

test('迁移失败保留原数据，每个连接强制外键', () => {
  const { db, open, dir } = tempDatabase()
  const { projectId } = writeProject(db, create())
  db.$client.close()
  expect(() => openDatabase(dir, dir + '/missing')).toThrow()
  const reopened = open()
  expect(getProject(reopened, projectId).name).toBe(input.name)
  expect(() =>
    reopened.$client.exec("INSERT INTO project_artifact_refs VALUES ('unknown','A','B')"),
  ).toThrow()
  expect(() => reopened.$client.exec('UPDATE projects SET budget_jpy=0')).toThrow()
  expect(() => getProject(reopened, 'missing')).toThrow(
    expect.objectContaining({ code: 'NOT_FOUND' }),
  )
})
