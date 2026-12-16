import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { onTestFinished } from 'vitest'
import { openDatabase, type Database } from '../packages/database/src'

export function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), 'research-test-'))
  const connections: Database[] = []
  function open() {
    const db = openDatabase(dir)
    connections.push(db)
    return db
  }
  onTestFinished(() => {
    for (const db of connections) if (db.$client.open) db.$client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { db: open(), open, dir }
}

export const input = {
  name: '项目',
  topic: '内部研究',
  objective: '目标',
  scope: '测试',
  budgetInput: '５０００',
}

export const create = () => ({ action: 'create', body: input, key: crypto.randomUUID() }) as const
