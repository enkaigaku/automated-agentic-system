import { expect, test } from 'vitest'
import { create, input, tempDatabase } from '../../../tests/database'
import { getProject, listProjects, writeProject } from './index'

const archive = (target: string, expectedVersion = 1) =>
  ({ action: 'archive', key: crypto.randomUUID(), target, body: { expectedVersion } }) as const
const update = (target: string, expectedVersion = 1) =>
  ({
    action: 'update',
    key: crypto.randomUUID(),
    target,
    body: { expectedVersion, fields: { ...input, name: '新名称' } },
  }) as const

test('AC-03/10/11 重放原始回执，读取最新详情及引用', () => {
  const { db, open } = tempDatabase()
  const first = create()
  const { projectId: id } = writeProject(db, first)
  expect(writeProject(db, { ...first, body: { ...input, budgetInput: '5,000' } }).projectId).toBe(
    id,
  )
  expect(() => writeProject(db, { ...first, body: { ...input, name: '其他' } })).toThrow(
    expect.objectContaining({ code: 'KEY_REUSED' }),
  )
  const second = update(id)
  const third = archive(id, 2)
  db.$client.prepare('INSERT INTO project_artifact_refs VALUES (?,?,?)').run(id, 'a', '报告')
  writeProject(db, second)
  writeProject(db, third)
  db.$client.close()
  const reopened = open()
  for (const [i, cmd] of [first, second, third].entries())
    expect(writeProject(reopened, cmd)).toEqual({ projectId: id, committedVersion: i + 1 })
  expect(listProjects(reopened, false)).toEqual([])
  expect(listProjects(reopened, true)).toHaveLength(1)
  expect(getProject(reopened, id)).toMatchObject({
    version: 3,
    name: '新名称',
    artifactRefs: [{ artifactId: 'a', label: '报告' }],
    readyForPlanning: false,
  })
  expect(() => writeProject(reopened, update(id, 3))).toThrow(
    expect.objectContaining({ code: 'ARCHIVED' }),
  )
})

test.each([true, false])('AC-12 两连接竞争，归档优先 %s', (archiveFirst) => {
  const { db, open } = tempDatabase()
  const other = open()
  const { projectId } = writeProject(db, create())
  const a = archive(projectId),
    u = update(projectId)
  writeProject(db, archiveFirst ? a : u)
  expect(() => writeProject(other, archiveFirst ? u : a)).toThrow(
    expect.objectContaining({ code: 'VERSION_CONFLICT' }),
  )
  expect(getProject(other, projectId).version).toBe(2)
})

test('AC-08/11 三种命令在回执失败时全部回滚', () => {
  const { db } = tempDatabase()
  const { projectId } = writeProject(db, create())
  const before = getProject(db, projectId)
  db.$client.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON project_receipts BEGIN SELECT RAISE(ABORT,'injected'); END",
  )
  for (const cmd of [create(), update(projectId), archive(projectId)]) {
    expect(() => writeProject(db, cmd)).toThrow()
    expect(getProject(db, projectId)).toEqual(before)
    expect(db.$client.prepare('SELECT * FROM projects').all()).toHaveLength(1)
    expect(db.$client.prepare('SELECT * FROM project_receipts').all()).toHaveLength(1)
  }
})
