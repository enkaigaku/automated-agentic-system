import { asc, desc, eq, sql } from 'drizzle-orm'
import { ProjectError, readiness, type Summary, type Project } from '@research/projects'
import { projects, refs } from './schema'
import type { Database } from './open'

function summary(row: typeof projects.$inferSelect): Summary {
  return {
    id: row.id,
    name: row.name,
    topic: row.topic,
    version: row.version,
    updatedAt: new Date(row.updatedAt).toISOString(),
    archivedAt: row.archivedAt === null ? null : new Date(row.archivedAt).toISOString(),
  }
}

export function listProjects(db: Database, archived: boolean) {
  return db
    .select()
    .from(projects)
    .where(sql`(${projects.archivedAt} IS NOT NULL) = ${Number(archived)}`)
    .orderBy(desc(projects.updatedAt), asc(projects.id))
    .all()
    .map(summary)
}

export function getProject(db: Database, id: string): Project {
  return db.transaction((tx) => {
    const row = tx.select().from(projects).where(eq(projects.id, id)).get()
    if (!row) throw new ProjectError('NOT_FOUND', '找不到这个项目')
    const artifactRefs = tx
      .select({ artifactId: refs.artifactId, label: refs.label })
      .from(refs)
      .where(eq(refs.projectId, id))
      .all()
    return {
      ...summary(row),
      objective: row.objective,
      scope: row.scope,
      budgetJpy: row.budgetJpy,
      createdAt: new Date(row.createdAt).toISOString(),
      ...readiness(row, row.archivedAt !== null),
      artifactRefs,
    }
  })
}
