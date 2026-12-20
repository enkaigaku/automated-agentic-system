import { createHash, randomUUID } from 'node:crypto'
import { eq, and, isNull } from 'drizzle-orm'
import { normalize, ProjectError, type Command } from '@research/projects'
import type { Database } from './open'
import { projects, receipts } from './schema'
import { invalidate } from './planning/storage'

function conflict() {
  return new ProjectError('VERSION_CONFLICT', '项目已在其他窗口更新，请核对最新内容。')
}

export function writeProject(db: Database, command: Command) {
  const { key, action, body } = command
  const fields = action === 'archive' ? null : normalize(action === 'update' ? body.fields : body)
  const target = command.action === 'create' ? null : command.target
  const expected = action === 'create' ? null : body.expectedVersion
  const fingerprint = [
    action,
    target,
    expected,
    fields?.name,
    fields?.topic,
    fields?.objective,
    fields?.scope,
    fields?.budgetJpy,
  ]
  const commandHash = createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex')
  // A retry can arrive after another user edit. Resolve its receipt before checking the live version.
  return db.transaction(
    (tx) => {
      const previous = tx.select().from(receipts).where(eq(receipts.requestId, key)).get()
      if (previous) {
        if (previous.commandHash !== commandHash)
          throw new ProjectError('KEY_REUSED', '提交标识已用于其他操作，请核对项目。')
        return { projectId: previous.projectId, committedVersion: previous.committedVersion }
      }
      const projectId = target ?? randomUUID()
      const now = Date.now()
      const committedVersion = (expected ?? 0) + 1
      if (action === 'create' && fields) {
        tx.insert(projects)
          .values({ id: projectId, ...fields, version: 1, createdAt: now, updatedAt: now })
          .run()
      } else {
        const row = tx.select().from(projects).where(eq(projects.id, projectId)).get()
        if (!row) throw new ProjectError('NOT_FOUND', '找不到这个项目')
        if (row.version !== expected) throw conflict()
        if (row.archivedAt !== null) throw new ProjectError('ARCHIVED', '项目已归档，仅可查阅。')
        const updatedAt = Math.max(row.updatedAt + 1, now)
        const result = tx
          .update(projects)
          .set({
            ...fields,
            updatedAt,
            version: committedVersion,
            archivedAt: action === 'archive' ? updatedAt : null,
          })
          .where(
            and(
              eq(projects.id, projectId),
              eq(projects.version, expected),
              isNull(projects.archivedAt),
            ),
          )
          .run()
        if (result.changes !== 1) throw conflict()
        invalidate(
          tx,
          projectId,
          new Date(updatedAt).toISOString(),
          !!fields &&
            (fields.topic !== row.topic ||
              fields.objective !== row.objective ||
              fields.scope !== row.scope),
        )
      }
      const receipt = { projectId, committedVersion }
      tx.insert(receipts)
        .values({ requestId: key, commandHash, ...receipt })
        .run()
      return receipt
    },
    { behavior: 'immediate' },
  )
}
