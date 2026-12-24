import { createHash } from 'node:crypto'
import { and, desc, eq, asc } from 'drizzle-orm'
import {
  PlanningError,
  requestBlocks,
  planStatus,
  budget,
  requestSchema,
  planSchema,
  overviewSchema,
  type PlanningRequest,
  type Capability,
  type Budget,
  type Basis,
  type Overview,
} from '@research/planning'
import { researchRuns, projects, planningHeads, planningRequests, planVersions } from '../schema'
import type { Database } from '../open'

export type Store = Pick<Database, 'select' | 'update' | 'insert'>

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function project(tx: Store, id: string) {
  const row = tx.select().from(projects).where(eq(projects.id, id)).get()
  if (!row) throw new PlanningError('NOT_FOUND', '未找到项目', 404)
  return row
}

export function head(tx: Store, id: string) {
  return (
    tx.select().from(planningHeads).where(eq(planningHeads.projectId, id)).get() ?? {
      projectId: id,
      current: null,
      last: 0,
      epoch: 0,
    }
  )
}

export function putHead(tx: Store, value: typeof planningHeads.$inferSelect) {
  tx.insert(planningHeads)
    .values(value)
    .onConflictDoUpdate({ target: planningHeads.projectId, set: value })
    .run()
}

export function requests(tx: Store, id: string) {
  return tx
    .select()
    .from(planningRequests)
    .where(eq(planningRequests.projectId, id))
    .orderBy(asc(planningRequests.id))
    .all()
    .map((r) => requestSchema.parse(JSON.parse(r.snapshot)))
    .sort((a, b) => b.authorizedAt.localeCompare(a.authorizedAt))
}

export function requestRow(tx: Store, id: string, requestId: string) {
  const row = tx
    .select()
    .from(planningRequests)
    .where(and(eq(planningRequests.projectId, id), eq(planningRequests.id, requestId)))
    .get()
  if (!row) throw new PlanningError('NOT_FOUND', '未找到规划请求', 404)
  return { ...row, request: requestSchema.parse(JSON.parse(row.snapshot)) }
}

export function updateRequest(
  tx: Store,
  r: PlanningRequest,
  at: string,
  kind: string,
  reason: string | null = null,
) {
  r.updatedAt = at
  r.events.push({ at, kind, reason })
  tx.update(planningRequests)
    .set({ snapshot: JSON.stringify(requestSchema.parse(r)) })
    .where(eq(planningRequests.id, r.requestId))
    .run()
}

export function cancel(
  tx: Store,
  r: PlanningRequest,
  at: string,
  decision: 'revoked' | 'invalidated',
) {
  if (r.result !== 'reserved')
    throw new PlanningError('ALREADY_DISPATCHED', '请求已处理，可能产生费用，请核对原请求。')
  r.result = 'cancelled'
  r.decision = decision
  r.billing = 'released'
  r.heldJpy = 0
  r.settledJpy = 0
  r.overrunJpy = 0
  r.reason = decision === 'revoked' ? '已撤销' : '规划条件已变更'
  updateRequest(tx, r, at, 'cancelled', r.reason)
}

export function invalidate(tx: Store, id: string, at: string, changedInput = false) {
  if (changedInput) {
    const h = head(tx, id)
    putHead(tx, { ...h, epoch: h.epoch + 1, current: null })
  }
  for (const r of requests(tx, id)) if (r.result === 'reserved') cancel(tx, r, at, 'invalidated')
}

export function readPlanning(tx: Store, id: string, cap: Capability): Overview {
  const p = project(tx, id),
    h = head(tx, id)
  const versions = tx
    .select()
    .from(planVersions)
    .where(eq(planVersions.projectId, id))
    .orderBy(desc(planVersions.version))
    .all()
    .map((row) => {
      const plan = planSchema.parse(JSON.parse(row.snapshot))
      plan.status = planStatus(
        p.archivedAt !== null,
        row.epoch === h.epoch,
        row.version === h.current,
        plan.confirmedAt !== null,
      )
      return plan
    })
  const current = versions.find((v) => v.version === h.current)
  const basis: Basis = {
    projectVersion: p.version,
    plan: current
      ? { version: current.version, revision: current.revision, confirmed: !!current.confirmedAt }
      : null,
  }
  const missingFields = (['objective', 'scope', 'budgetJpy'] as const).filter((k) => p[k] === null)
  const executionJpy = tx
    .select({ value: researchRuns.spent })
    .from(researchRuns)
    .where(eq(researchRuns.projectId, id))
    .all()
    .reduce((sum, r) => sum + r.value, 0)
  const rows = requests(tx, id)
  const block: Budget['blockedBy'] = []
  if (p.archivedAt !== null) block.push('ARCHIVED')
  if (missingFields.length) block.push('MISSING_INPUT')
  block.push(...requestBlocks(rows))
  if (!cap.enabled) block.push('UNAVAILABLE')
  return overviewSchema.parse({
    projectId: id,
    basis,
    versions,
    missingFields,
    requests: rows,
    budget: executionJpy
      ? {
          ...budget(p.budgetJpy, [...rows, { heldJpy: 0, settledJpy: executionJpy }], block),
          executionJpy,
        }
      : budget(p.budgetJpy, rows, block),
    availability: { enabled: cap.enabled, reason: cap.enabled ? null : cap.reason },
  })
}

export function requireBasis(basis: Basis, o: Overview) {
  if (digest(basis) !== digest(o.basis))
    throw new PlanningError('STALE_BASIS', '项目或计划已更新，请核对最新版。')
}
