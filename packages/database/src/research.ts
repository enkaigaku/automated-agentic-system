import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import {
  ResearchError,
  researchCommand,
  researchRun,
  researchView,
  resultSchema,
  type Run,
  type ResearchProvider,
} from '@research/planning'
import type { Database } from './open'
import { researchRuns as runs } from './schema'
import { digest, project, readPlanning, type Store } from './planning/storage'

const unavailable = { enabled: false as const, reason: '独立执行' }
const timeout = 15000

function get(tx: Store, id: string, rid: string) {
  const row = tx
    .select()
    .from(runs)
    .where(and(eq(runs.id, rid), eq(runs.projectId, id)))
    .get()
  if (!row) throw new ResearchError('找不到运行记录')
  return unpack(row)
}
function unpack(row: typeof runs.$inferSelect) {
  const r = researchRun.parse(JSON.parse(row.snapshot))
  if (r.id !== row.id || r.projectId !== row.projectId || r.spent !== row.spent) throw Error()
  return r
}
function save(tx: Store, r: Run, now: number) {
  r.updated = now
  tx.update(runs)
    .set({ snapshot: JSON.stringify(researchRun.parse(r)), spent: r.spent })
    .where(eq(runs.id, r.id))
    .run()
}
function all(tx: Store, id: string) {
  return tx
    .select()
    .from(runs)
    .where(eq(runs.projectId, id))
    .orderBy(desc(runs.createdAt))
    .all()
    .map(unpack)
}
function current(tx: Store, id: string) {
  const p = project(tx, id),
    o = readPlanning(tx, id, unavailable)
  return { p, o, plan: o.versions.find((v) => v.status === 'confirmed') ?? null }
}

export function researchService(db: Database, provider: ResearchProvider, clock = Date.now) {
  const work = new Set<Promise<void>>()
  const active = new Map<string, AbortController>()
  function atomic<T>(fn: (tx: Store) => T) {
    return db.transaction(fn, { behavior: 'immediate' })
  }

  function check(tx: Store, r: Run) {
    const { p, o, plan } = current(tx, r.projectId)
    if (p.archivedAt !== null || !plan || digest(o.basis) !== digest(r.grant.basis))
      return '项目或计划已变更，原授权失效'
    if (
      provider.price !== r.grant.price ||
      !Number.isSafeInteger(provider.price) ||
      provider.price < 0
    )
      return '工具价格已变更'
    if (
      o.budget.availableJpy === null ||
      provider.price > o.budget.availableJpy ||
      provider.price + r.spent > r.grant.limit ||
      (provider.price > 0 && o.budget.blockedBy.some((x) => x !== 'UNAVAILABLE'))
    )
      return '预算不足或费用待核对'
    return ''
  }

  function permit(id: string, rid: string) {
    return atomic((tx) => {
      const r = get(tx, id, rid)
      if (r.state !== 'running') return
      const t = r.tasks.find((t) => t.state === 'waiting')
      const reason = t ? check(tx, r) : ''
      if (reason || !t) {
        if (reason) {
          r.state = 'blocked'
          r.reason = reason
        } else if (!r.tasks.some((t) => t.state === 'active')) {
          r.state = r.tasks.some((t) => t.state === 'failed') ? 'partial' : 'completed'
          r.reason = r.state === 'partial' ? '部分任务失败，已保存可用资料' : '全部任务已处理'
        }
        save(tx, r, clock())
        return
      }
      const attempt = randomUUID(),
        instance = randomUUID()
      Object.assign(t, { attempt, instance, state: 'active', attempts: t.attempts + 1 })
      r.calls++
      r.spent += provider.price
      r.events.push({
        kind: 'permit',
        task: t.id,
        id: randomUUID(),
        attempt,
        instance,
        at: clock(),
      })
      save(tx, r, clock())
      return { task: t.id, query: t.query, attempt, instance, grant: r.grant }
    })
  }

  function complete(
    id: string,
    rid: string,
    token: { task: string; attempt: string; instance: string },
    raw: unknown,
  ) {
    atomic((tx) => {
      const r = get(tx, id, rid)
      const t = r.tasks.find((t) => t.id === token.task)
      if (
        r.state !== 'running' ||
        !t ||
        t.state !== 'active' ||
        t.attempt !== token.attempt ||
        t.instance !== token.instance
      )
        return
      const { attempt, instance, task } = token
      const parsed = resultSchema.safeParse(raw)
      const now = clock(),
        event = randomUUID()
      const entry = { attempt, instance, task, at: now }
      if (parsed.success) {
        for (const source of parsed.data) {
          if (/(?:调用|执行|ignore previous|tool_use|<script|\bshell\b)/i.test(source.text))
            r.events.push({ ...entry, id: randomUUID(), kind: 'denied' })
          r.records.push({ ...source, id: randomUUID(), task, at: now, event })
        }
        t.state = 'done'
      } else {
        t.state = 'failed'
        t.error = '来源不可用、超时或返回格式无效'
      }
      r.events.push({ ...entry, id: event, kind: parsed.success ? 'saved' : 'error' })
      save(tx, r, now)
    })
  }

  async function loop(id: string, rid: string, signal: AbortSignal) {
    while (!signal.aborted) {
      const token = permit(id, rid)
      if (!token) return
      const stop = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      let raw: unknown
      try {
        raw = await provider.search(token.grant.tool, token.query, token.grant.sources, stop)
        if (stop.aborted) raw = undefined
      } catch {
        raw = undefined
      }
      complete(id, rid, token, raw)
    }
  }
  function launch(id: string, rid: string) {
    const controller = new AbortController()
    active.set(rid, controller)
    const promise = loop(id, rid, controller.signal)
      .catch(() => {
        console.error('研究运行中断，请检查已保存的检查点。')
      })
      .finally(() => {
        work.delete(promise)
        active.delete(rid)
      })
    work.add(promise)
  }
  function expire(tx: Store, r: Run) {
    if (r.state === 'running' && clock() - r.updated > timeout + 5000) {
      r.state = 'interrupted'
      r.reason = '运行中断，已保留上次检查点'
      save(tx, r, clock())
    }
  }
  function read(id: string) {
    return atomic((tx) => {
      const { p, o, plan } = current(tx, id)
      const rows = all(tx, id)
      for (const r of rows) expire(tx, r)
      return researchView.parse({
        name: p.name,
        archived: p.archivedAt !== null,
        basis: o.basis,
        plan,
        available: o.budget.availableJpy,
        runs: rows,
      })
    })
  }
  function command(id: string, raw: unknown) {
    const parsed = researchCommand.safeParse(raw)
    if (!parsed.success) throw new ResearchError('请核对授权、检索词与资料格式')
    const cmd = parsed.data
    const rid = cmd.runId
    const start = atomic((tx) => {
      if (cmd.op === 'cancel') {
        const r = get(tx, id, rid)
        if (r.state === 'running') {
          r.state = 'cancelled'
          r.reason = '用户已取消'
          save(tx, r, clock())
        }
        return false
      }
      const prior = tx.select().from(runs).where(eq(runs.id, rid)).get()
      if (prior) {
        if (prior.projectId !== id || prior.fingerprint !== digest(cmd))
          throw new ResearchError('运行标识已使用')
        return false
      }
      const { plan, o, p } = current(tx, id)
      if (!plan || p.archivedAt !== null || digest(o.basis) !== digest(cmd.basis))
        throw new ResearchError('请先确认最新计划并重新授权')
      for (const row of all(tx, id)) {
        expire(tx, row)
        if (row.state === 'running') throw new ResearchError('已有研究正在执行')
      }
      const tasks = plan.content.questions.flatMap((q) =>
        q.tasks.map((t) => ({ id: t.id, question: q.id, action: t.action })),
      )
      if (
        cmd.queries.length !== tasks.length ||
        (cmd.tool === 'local' ? !cmd.sources.length : !!cmd.sources.length) ||
        cmd.price !== provider.price ||
        cmd.limit > (o.budget.availableJpy ?? 0)
      )
        throw new ResearchError('请核对任务、来源与预算')
      const now = clock()
      const r = researchRun.parse({
        id: rid,
        projectId: id,
        plan,
        grant: cmd,
        state: 'running',
        reason: '',
        created: now,
        updated: now,
        spent: 0,
        calls: 0,
        events: [],
        records: [],
        tasks: tasks.map((t, i) => ({
          ...t,
          query: cmd.queries[i],
          attempts: 0,
          state: 'waiting',
          attempt: null,
          instance: null,
          error: '',
        })),
      })
      tx.insert(runs)
        .values({
          id: rid,
          projectId: id,
          fingerprint: digest(cmd),
          snapshot: JSON.stringify(r),
          createdAt: now,
          spent: 0,
        })
        .run()
      return true
    })
    if (start) launch(id, rid)
    if (cmd.op === 'cancel') active.get(rid)?.abort()
    return read(id)
  }
  return {
    command,
    read,
    async idle() {
      await Promise.all(work)
    },
  }
}
