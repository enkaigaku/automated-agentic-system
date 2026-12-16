import { sql } from 'drizzle-orm'
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  unique,
  index,
  check,
} from 'drizzle-orm/sqlite-core'

export const projects = sqliteTable(
  'projects',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    topic: text().notNull(),
    objective: text(),
    scope: text(),
    budgetJpy: integer('budget_jpy'),
    version: integer().notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    archivedAt: integer('archived_at'),
  },
  (t) => [
    check('name_required', sql`length(trim(name)) > 0`),
    check('topic_required', sql`length(trim(topic)) > 0`),
    check('objective_valid', sql`objective IS NULL OR length(trim(objective)) > 0`),
    check('scope_valid', sql`scope IS NULL OR length(trim(scope)) > 0`),
    check(
      'budget_valid',
      sql`budget_jpy IS NULL OR (typeof(budget_jpy)='integer' AND budget_jpy BETWEEN 1 AND 999999999)`,
    ),
    check('version_valid', sql`version >= 1`),
    check(
      'time_valid',
      sql`updated_at >= created_at AND (archived_at IS NULL OR archived_at = updated_at)`,
    ),
    index('projects_list').on(sql`(archived_at IS NOT NULL)`, sql`updated_at DESC`, t.id),
  ],
)

export const receipts = sqliteTable(
  'project_receipts',
  {
    requestId: text('request_id').primaryKey(),
    commandHash: text('command_hash').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    committedVersion: integer('committed_version').notNull(),
  },
  (t) => [
    unique().on(t.projectId, t.committedVersion),
    check('receipt_version', sql`committed_version>=1`),
  ],
)

export const refs = sqliteTable(
  'project_artifact_refs',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    artifactId: text('artifact_id').notNull(),
    label: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.artifactId] })],
)
