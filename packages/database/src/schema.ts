import { sql } from 'drizzle-orm'
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  unique,
  uniqueIndex,
  foreignKey,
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

const owner = () =>
  text('project_id')
    .notNull()
    .references(() => projects.id)

export const planningHeads = sqliteTable(
  'planning_heads',
  {
    projectId: owner().primaryKey(),
    epoch: integer().notNull().default(0),
    last: integer().notNull().default(0),
    current: integer(),
  },
  () => [
    check(
      'head_valid',
      sql`epoch >= 0 AND last >= 0 AND (current IS NULL OR (current=last AND current>0))`,
    ),
  ],
)

export const planningQuotes = sqliteTable(
  'planning_quotes',
  {
    id: text().primaryKey(),
    projectId: owner(),
    snapshot: text().notNull(),
    state: text({ enum: ['open', 'declined', 'consumed'] }).notNull(),
  },
  (t) => [
    unique().on(t.projectId, t.id),
    check('quote_state', sql`state in ('open','declined','consumed')`),
  ],
)

export const planningRequests = sqliteTable(
  'planning_requests',
  {
    id: text().primaryKey(),
    projectId: owner(),
    quoteId: text('quote_id').unique().notNull(),
    attemptId: text('attempt_id').unique().notNull(),
    snapshot: text().notNull(),
    checkPending: integer('check_pending', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    unique().on(t.projectId, t.id),
    foreignKey({
      columns: [t.projectId, t.quoteId],
      foreignColumns: [planningQuotes.projectId, planningQuotes.id],
    }),
    uniqueIndex('planning_one_active')
      .on(t.projectId)
      .where(sql`json_extract(snapshot,'$.result') in ('reserved','dispatching','unknown')`),
    check(
      'planning_amounts',
      sql`json_type(snapshot,'$.heldJpy') IS 'integer'
        AND json_extract(snapshot,'$.heldJpy') BETWEEN 0 AND 9007199254740991
        AND (json_type(snapshot,'$.settledJpy') IS 'null' OR
          (json_type(snapshot,'$.settledJpy') IS 'integer' AND json_extract(snapshot,'$.settledJpy') BETWEEN 0 AND 9007199254740991))
        AND (json_type(snapshot,'$.overrunJpy') IS 'null' OR
          (json_type(snapshot,'$.overrunJpy') IS 'integer' AND json_extract(snapshot,'$.overrunJpy') BETWEEN 0 AND 9007199254740991))`,
    ),
    check(
      'request_owner',
      sql`json_extract(snapshot,'$.quote.projectId') IS project_id AND json_extract(snapshot,'$.requestId') IS id AND json_extract(snapshot,'$.quote.quoteId') IS quote_id`,
    ),
  ],
)

export const planVersions = sqliteTable(
  'plan_versions',
  {
    projectId: owner(),
    version: integer().notNull(),
    epoch: integer().notNull(),
    requestId: text('request_id').unique(),
    snapshot: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.version] }),
    foreignKey({
      columns: [t.projectId, t.requestId],
      foreignColumns: [planningRequests.projectId, planningRequests.id],
    }),
    check(
      'plan_version',
      sql`version>0 AND epoch>=0 AND json_extract(snapshot,'$.version') IS version`,
    ),
  ],
)

export const planningReceipts = sqliteTable('planning_receipts', {
  key: text().primaryKey(),
  projectId: owner(),
  digest: text().notNull(),
  response: text().notNull(),
})

export const planningEvents = sqliteTable('planning_events', {
  eventId: text('event_id').primaryKey(),
  requestId: text('request_id')
    .notNull()
    .references(() => planningRequests.id),
  kind: text().notNull(),
  digest: text().notNull(),
  at: integer().notNull(),
})

export const planningBindings = sqliteTable('planning_bindings', {
  quoteId: text('quote_id')
    .primaryKey()
    .references(() => planningQuotes.id),
  providerId: text('provider_id').notNull(),
  instanceId: text('instance_id').unique(),
  claimedAt: integer('claimed_at'),
  configVersion: text('config_version'),
  closedAt: integer('closed_at'),
  usageEventId: text('usage_event_id').unique(),
})

export const planningCalls = sqliteTable(
  'planning_calls',
  {
    providerId: text('provider_id').notNull(),
    callId: text('call_id').notNull(),
    requestId: text('request_id')
      .notNull()
      .references(() => planningRequests.id),
  },
  (t) => [
    primaryKey({ columns: [t.providerId, t.callId] }),
    index('planning_calls_request').on(t.requestId),
  ],
)

export const planningEvidence = sqliteTable(
  'planning_evidence',
  {
    seq: integer().primaryKey({ autoIncrement: true }),
    eventId: text('event_id')
      .notNull()
      .unique()
      .references(() => planningEvents.eventId),
    requestId: text('request_id')
      .notNull()
      .references(() => planningRequests.id),
    kind: text({ enum: ['usage', 'invoice'] }).notNull(),
    status: text({ enum: ['accepted', 'conflict', 'correction'] }).notNull(),
    snapshot: text().notNull(),
  },
  (t) => [index('planning_evidence_request').on(t.requestId, t.kind, t.seq)],
)

export const planningTransfers = sqliteTable(
  'planning_transfers',
  {
    callId: text('call_id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => planningRequests.id),
    providerId: text('provider_id').notNull(),
    attemptId: text('attempt_id').notNull(),
    instanceId: text('instance_id')
      .notNull()
      .references(() => planningBindings.instanceId),
    configVersion: text('config_version').notNull(),
    startedAt: integer('started_at').notNull(),
    upstreamId: text('upstream_id'),
    completedAt: integer('completed_at'),
    recordId: text('record_id').unique(),
    usage: text(),
    conflict: text(),
  },
  (t) => [
    index('planning_transfers_request').on(t.requestId),
    uniqueIndex('planning_transfers_upstream').on(t.providerId, t.upstreamId),
    check(
      'complete_transfer',
      sql`(usage IS NULL AND completed_at IS NULL AND record_id IS NULL AND upstream_id IS NULL) OR (usage IS NOT NULL AND completed_at IS NOT NULL AND record_id IS NOT NULL AND upstream_id IS NOT NULL)`,
    ),
  ],
)

export const researchRuns = sqliteTable(
  'research_runs',
  {
    id: text().primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    fingerprint: text().notNull(),
    createdAt: integer('created_at').notNull(),
    snapshot: text().notNull(),
    spent: integer().notNull(),
  },
  (t) => [
    index('research_by_project').on(t.projectId, t.createdAt),
    check('research_money', sql`${t.spent}>=0`),
  ],
)

export const budgetChanges = sqliteTable(
  'research_budget_changes',
  {
    id: text().primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    version: integer().notNull(),
    prior: integer(),
    amount: integer().notNull(),
    at: integer().notNull(),
  },
  (t) => [
    unique().on(t.projectId, t.version),
    check('research_change_valid', sql`${t.amount} BETWEEN 1 AND 999999999`),
  ],
)
