import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { tempDatabase, create } from '../database'
import { openDatabase, writeProject, getProject } from '../../packages/database/src'
import journal from '../../packages/database/drizzle/meta/_journal.json'

it('旧库升级、失败回退和重新打开后保留原写回执与成果引用', () => {
  const { dir } = tempDatabase()
  const old = join(dir, 'old'),
    migrations = join(dir, 'migrations')
  mkdirSync(join(migrations, 'meta'), { recursive: true })
  const first = journal.entries[0]
  const sql = first.tag + '.sql'
  copyFileSync(
    join(import.meta.dirname, '../../packages/database/drizzle', sql),
    join(migrations, sql),
  )
  const save = (entries: typeof journal.entries) =>
    writeFileSync(join(migrations, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }))
  save([first])
  const legacy = openDatabase(old, migrations)
  const command = create()
  const saved = writeProject(legacy, command)
  legacy.$client
    .prepare("INSERT INTO project_artifact_refs VALUES (?, 'ref', '旧记录')")
    .run(saved.projectId)
  const empty = create()
  const archived = writeProject(legacy, {
    ...empty,
    body: { ...empty.body, budgetInput: '' },
  }).projectId
  // Seed the archived row at schema 0000, before the planning write hook exists.
  legacy.$client
    .prepare(
      'UPDATE projects SET version=2,updated_at=updated_at+1, archived_at=updated_at+1 WHERE id=?',
    )
    .run(archived)
  const before = getProject(legacy, archived)
  expect(before.archivedAt).toBeTruthy()
  expect(before.budgetJpy).toBeNull()
  legacy.$client.close()
  const backup = join(dir, 'before.sqlite')
  const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
  copyFileSync(join(old, 'projects.sqlite'), backup)
  const originalHash = hash(join(old, 'projects.sqlite'))
  expect(hash(backup)).toBe(originalHash)
  save([first, { ...journal.entries[1], tag: 'failed' }])
  writeFileSync(
    join(migrations, 'failed.sql'),
    'CREATE TABLE planning_heads (x int);\n--> statement-breakpoint\ninvalid;',
  )
  expect(() => openDatabase(old, migrations)).toThrow(/invalid;/)
  for (let i = 0; i < 2; i++) {
    const migrated = openDatabase(old)
    try {
      expect(getProject(migrated, archived)).toEqual(before)
      expect(writeProject(migrated, command)).toEqual(saved)
      expect(
        migrated.$client
          .prepare('SELECT label FROM project_artifact_refs WHERE project_id=?')
          .get(saved.projectId),
      ).toEqual({ label: '旧记录' })
      expect(migrated.$client.prepare('SELECT project_id FROM planning_heads').all()).toEqual([])
      expect(migrated.$client.pragma('foreign_key_check')).toEqual([])
    } finally {
      migrated.$client.close()
    }
  }
  // Roll back only an isolated copy. Never point the old schema at the upgraded ledger.
  const restore = join(dir, 'restore')
  mkdirSync(restore)
  copyFileSync(backup, join(restore, 'projects.sqlite'))
  save([first])
  const restored = openDatabase(restore, migrations)
  try {
    expect(getProject(restored, archived)).toEqual(before)
    expect(writeProject(restored, command)).toEqual(saved)
    expect(
      restored.$client.prepare("SELECT name FROM sqlite_master WHERE name='planning_heads'").get(),
    ).toBeUndefined()
  } finally {
    restored.$client.close()
  }
  expect(hash(backup)).toBe(originalHash)
})
