import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { tempDatabase, create } from '../database'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { SyntheticProvider, acceptance } from './provider'
import {
  planningService,
  openDatabase,
  writeProject,
  getProject,
} from '../../packages/database/src'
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

it('002A AC-07 从 0002 迁移保留原表，失败后可重试', async () => {
  const { dir, db } = tempDatabase()
  const provider = new SyntheticProvider()
  const clock = () => Date.UTC(2026, 11, 1)
  const service = planningService(db, provider, clock)
  const key = () => crypto.randomUUID()
  function start() {
    const { projectId: id } = writeProject(db, create())
    const quote = quoteSchema.parse(service.write(id, key(), 'quote', service.read(id).basis))
    const { requestId } = requestReceipt.parse(
      service.write(id, key(), 'authorize', acceptance, quote.quoteId),
    )
    return { id, requestId }
  }
  const { id, requestId } = start(),
    pending = start()
  const acceptedEventId = key(),
    conflictEventId = key()
  provider.patch = (e) => (e.signal.kind === 'usage' ? { eventId: acceptedEventId } : {})
  await service.run(id, requestId)
  provider.events = [{ kind: 'usage', usage: [{ category: 'tokens', units: 1000 }] }]
  provider.patch = () => ({ eventId: conflictEventId })
  await service.inspect(id, requestId)
  provider.patch = (e) => ({
    proof: {
      final: true,
      records: [{ ...e.signal, callId: e.attemptId, recordId: key() }],
      replaces: { acceptedEventId, conflictEventId },
    },
  })
  await service.inspect(id, requestId)
  expect(service.request(id, requestId)).toMatchObject({ result: 'succeeded', settledJpy: 15 })
  const before = [service.read(id), service.read(pending.id)]
  const path = join(dir, 'pre-api'),
    folder = join(dir, 'upgrades')
  mkdirSync(join(folder, 'meta'), { recursive: true })
  const entries = journal.entries.slice(0, 3)
  for (const { tag } of entries)
    copyFileSync(
      join(import.meta.dirname, '../../packages/database/drizzle', tag + '.sql'),
      join(folder, tag + '.sql'),
    )
  const meta = join(folder, 'meta/_journal.json')
  writeFileSync(meta, JSON.stringify({ ...journal, entries }))
  const old = openDatabase(path, folder)
  // Copy only columns available at 0002. New nullable fields cannot seed the upgrade.
  old.$client.prepare('ATTACH DATABASE ? AS fixture').run(join(dir, 'projects.sqlite'))
  for (const table of [
    'projects',
    'project_receipts',
    'planning_heads',
    'planning_quotes',
    'planning_requests',
    'plan_versions',
    'planning_events',
    'planning_receipts',
    'planning_calls',
    'planning_evidence',
  ])
    old.$client.exec('INSERT INTO main.' + table + ' SELECT * FROM fixture.' + table)
  old.$client.exec(
    'INSERT INTO main.planning_bindings SELECT quote_id,provider_id,instance_id,claimed_at FROM fixture.planning_bindings',
  )
  old.$client.exec('DETACH DATABASE fixture')
  old.$client.close()
  const backup = join(dir, 'backup')
  mkdirSync(backup)
  copyFileSync(join(path, 'projects.sqlite'), join(backup, 'projects.sqlite'))
  writeFileSync(
    meta,
    JSON.stringify({
      ...journal,
      entries: [...entries, { ...journal.entries[3], when: entries[2].when + 1, tag: 'fail' }],
    }),
  )
  writeFileSync(
    join(folder, 'fail.sql'),
    'ALTER TABLE planning_bindings ADD closed_at integer;\n--> statement-breakpoint\ninvalid;',
  )
  expect(() => openDatabase(path, folder)).toThrow()
  const current = openDatabase(path)
  try {
    expect(current.$client.prepare('SELECT * FROM planning_transfers').all()).toEqual([])
    const migrated = planningService(current, provider, clock)
    expect([migrated.read(id), migrated.read(pending.id)]).toEqual(before)
    expect(migrated.request(pending.id, pending.requestId)).toMatchObject({
      heldJpy: 30,
      result: 'reserved',
    })
    expect(
      current.$client
        .prepare("SELECT count(*) n FROM planning_evidence WHERE status='correction'")
        .get(),
    ).toEqual({ n: 1 })
    expect(() =>
      current.$client.exec("UPDATE planning_bindings SET instance_id='duplicate'"),
    ).toThrow(/UNIQUE/)
    writeFileSync(meta, JSON.stringify({ ...journal, entries }))
    const restored = openDatabase(backup, folder)
    try {
      expect(restored.$client.prepare('SELECT count(*) n FROM plan_versions').get()).toEqual({
        n: 1,
      })
      expect(() => restored.$client.prepare('SELECT * FROM planning_transfers')).toThrow()
    } finally {
      restored.$client.close()
    }
    expect(current.$client.pragma('foreign_key_check')).toEqual([])
  } finally {
    current.$client.close()
  }
})

it('003 AC-02 从 0003 升级后保留项目，运行表可用', () => {
  const { dir } = tempDatabase()
  const migrations = join(dir, 'before'),
    old = join(dir, 'data')
  mkdirSync(join(migrations, 'meta'), { recursive: true })
  const entries = journal.entries.slice(0, 4)
  for (const { tag } of entries)
    copyFileSync(
      join(import.meta.dirname, '../../packages/database/drizzle', tag + '.sql'),
      join(migrations, tag + '.sql'),
    )
  writeFileSync(join(migrations, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }))
  const first = openDatabase(old, migrations)
  const { projectId } = writeProject(first, create())
  first.$client.close()
  const current = openDatabase(old)
  try {
    expect(getProject(current, projectId)).toBeTruthy()
    expect(current.$client.prepare('SELECT id FROM research_runs').all()).toEqual([])
  } finally {
    current.$client.close()
  }
})
