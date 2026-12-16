import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import SQLite from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

export function openDatabase(
  directory = process.env.RESEARCH_OS_DATA_DIR || join(homedir(), '.research-os'),
  migrationsFolder = join(import.meta.dirname, '../drizzle'),
) {
  mkdirSync(directory, { recursive: true })
  const connection = new SQLite(join(directory, 'projects.sqlite'), { timeout: 2000 })
  try {
    connection.pragma('foreign_keys = ON')
    const db = drizzle(connection)
    migrate(db, { migrationsFolder })
    return db
  } catch (error) {
    connection.close()
    throw error
  }
}

export type Database = ReturnType<typeof openDatabase>
