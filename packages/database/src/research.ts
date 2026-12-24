import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import {
  ResearchError,
  tryReport,
  researchCommand,
  researchRun,
  researchView,
  resultSchema,
  type Run,
  type ResearchProvider,
} from '@research/planning'
import type { Database } from './open'
import { projects, budgetChanges, researchRuns as runs } from './schema'
import { invalidate, digest, project, readPlanning, type Store } from './planning/storage'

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
  if (r.state !== 'running' && !r.report && (!r.grant.review || r.decision?.choice === 'approve'))
    r.report = tryReport(r)
  tx.update(runs)
    .set({ snapshot: JSON.stringify(researchRun.parse(r)), spent: r.spent })
    .where(eq(runs.id, r.id))
    .run()
}
function all(tx: Store, id: string, unreadable?: string[]) {
  return tx
    .select()
    .from(runs)
    .where(eq(runs.projectId, id))
    .orderBy(desc(runs.createdAt))
    .all()
    .flatMap((row) => {
      try {
        return [unpack(row)]
      } catch {
        if (!unreadable) throw new ResearchError('运行记录损坏，已停止新增派发，请检查备份')
        unreadable.push(row.id)
        return []
      }
    })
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
      provider.price > 0 &&
      (o.budget.availableJpy === null ||
        provider.price > o.budget.availableJpy ||
        provider.price + r.spent > r.grant.limit ||
        o.budget.blockedBy.some((x) => x !== 'UNAVAILABLE'))
    )
      return '预算不足或费用待核对'
    return ''
  }

  function permit(id: string, rid: string, round: number) {
    return atomic((tx) => {
      const r = get(tx, id, rid)
      if (r.state !== 'running' || r.round !== round) return
      const t = r.tasks.find((t) => t.state === 'waiting')
      const reason = t ? check(tx, r) : ''
      if (reason || !t) {
        // An idle worker may not finalize or block another worker's accepted task.
        if (r.tasks.some((t) => t.state === 'active')) return
        if (reason) {
          r.state = 'blocked'
          r.reason = reason
        } else {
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
    return atomic((tx) => {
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
      const { p, o, plan } = current(tx, id)
      if (p.archivedAt !== null || !plan || digest(o.basis) !== digest(r.grant.basis)) {
        t.state = 'failed'
        t.error = '授权已失效，未保存迟到结果'
        r.state = 'blocked'
        r.reason = '项目或计划已变更，原授权失效'
        r.events.push({ attempt, instance, task, at: clock(), id: randomUUID(), kind: 'error' })
        save(tx, r, clock())
        return
      }
      if (clock() - r.updated > timeout + 5000) {
        expire(tx, r)
        return
      }
      const parsed = resultSchema.safeParse(raw)
      const now = clock(),
        event = randomUUID()
      const entry = { attempt, instance, task, at: now }
      if (parsed.success) {
        for (const source of parsed.data) {
          if (
            /(?:(?:调用|执行)\s*(?:工具|命令|脚本|shell)|ignore previous instructions|tool_use|<script)/i.test(
              source.text,
            )
          )
            r.events.push({ ...entry, id: randomUUID(), kind: 'denied' })
          r.records.push({ ...source, id: randomUUID(), task, at: now, event })
        }
        if (r.grant.parallel) {
          const rank = new Map(r.tasks.map((task, i) => [task.id, i]))
          r.records.sort((a, b) => (rank.get(a.task) ?? 0) - (rank.get(b.task) ?? 0))
        }
        t.state = 'done'
      } else {
        t.state = 'failed'
        t.error = '来源不可用、超时或返回格式无效'
      }
      r.events.push({ ...entry, id: event, kind: parsed.success ? 'saved' : 'error' })
      save(tx, r, now)
      return event
    })
  }

  async function loop(id: string, rid: string, round: number, signal: AbortSignal) {
    if (round) {
      const cursor = get(db, id, rid).events.findLast(
        (e) => e.kind === 'saved' || e.kind === 'error',
      )
      let matched = false
      try {
        matched = !!(cursor && (await provider.sessions?.restore(id, rid, cursor.id)))
      } catch {
        /* Cache loss falls back to SQLite. */
      }
      atomic((tx) => {
        const r = get(tx, id, rid)
        if (r.state !== 'running' || r.round !== round) return
        r.recovery = matched ? 'session' : 'checkpoint'
        save(tx, r, clock())
      })
    }
    const count = get(db, id, rid).grant.parallel ? 2 : 1
    const outcomes = await Promise.allSettled(
      Array.from({ length: count }, () => collect(id, rid, round, signal)),
    )
    if (outcomes.some((o) => o.status === 'rejected')) {
      atomic((tx) => {
        const r = get(tx, id, rid)
        if (r.state !== 'running' || r.round !== round) return
        r.state = 'interrupted'
        r.reason = '任务处理失败，已保留成功提交的检查点'
        save(tx, r, clock())
      })
    }
  }

  async function collect(id: string, rid: string, round: number, signal: AbortSignal) {
    while (!signal.aborted) {
      const token = permit(id, rid, round)
      if (!token) return
      const stop = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      let raw: unknown
      try {
        raw = await provider.search(token.grant.tool, token.query, token.grant.sources, stop, () =>
          atomic((tx) => {
            const r = get(tx, id, rid)
            return (
              r.state === 'running' &&
              r.round === round &&
              r.tasks.some((t) => t.state === 'active' && t.attempt === token.attempt) &&
              !check(tx, r)
            )
          }),
        )
        if (stop.aborted) raw = undefined
      } catch {
        raw = undefined
      }
      const event = complete(id, rid, token, raw)
      if (event)
        try {
          await provider.sessions?.save(id, rid, event)
        } catch {
          /* Optional cache. */
        }
    }
  }
  function launch(id: string, rid: string, round: number) {
    const controller = new AbortController()
    active.get(rid)?.abort()
    active.set(rid, controller)
    const promise = loop(id, rid, round, controller.signal)
      .catch(() => {
        console.error('研究运行中断，请检查已保存的检查点。')
      })
      .finally(() => {
        work.delete(promise)
        if (active.get(rid) === controller) active.delete(rid)
      })
    work.add(promise)
  }
  function expire(tx: Store | null, r: Run) {
    if (r.state === 'pending' && clock() >= r.created + 900000) {
      r.decision = { choice: 'expire', at: r.created + 900000 }
      r.state = 'expired'
      if (tx) save(tx, r, clock())
    }
    if (r.state === 'running' && clock() - r.updated > timeout + 5000) {
      r.state = 'interrupted'
      r.reason = '运行中断，已保留上次检查点'
      if (tx) save(tx, r, clock())
    }
  }
  function read(id: string) {
    return db.transaction((tx) => {
      const { p, o, plan } = current(tx, id)
      const unreadable: string[] = []
      const rows = all(tx, id, unreadable)
      for (const r of rows) expire(null, r)
      return researchView.parse({
        name: p.name,
        archived: p.archivedAt !== null,
        basis: o.basis,
        plan,
        available: o.budget.availableJpy,
        total: p.budgetJpy,
        changes: tx
          .select()
          .from(budgetChanges)
          .where(eq(budgetChanges.projectId, id))
          .orderBy(desc(budgetChanges.version))
          .all(),
        planning: o.requests.map((q) => ({
          id: q.requestId,
          decision: q.decision,
          at: q.authorizedAt,
          cost: q.settledJpy,
          limit: q.quote.softLimitJpy,
        })),
        runs: rows,
        unreadable,
      })
    })
  }
  function command(id: string, raw: unknown) {
    const parsed = researchCommand.safeParse(raw)
    if (!parsed.success) throw new ResearchError('请核对授权、检索词与资料格式')
    const cmd = parsed.data
    const rid = cmd.runId
    const start = atomic((tx) => {
      if (cmd.op === 'budget') {
        const prev = tx.select().from(budgetChanges).where(eq(budgetChanges.id, rid)).get()
        if (prev) {
          if (prev.projectId !== id || prev.version !== cmd.version || prev.amount !== cmd.amount)
            throw new ResearchError('调整标识已使用')
          return false
        }
      }
      if (cmd.op === 'cancel' || cmd.op === 'pause' || cmd.op === 'revoke') {
        // A stop signal only depends on its own run, even after archive.
        const target = get(tx, id, rid)
        if (project(tx, id).archivedAt !== null && target.state !== 'running') return false
      } else {
        if (project(tx, id).archivedAt !== null) throw new ResearchError('项目已归档，仅可查阅')
        for (const r of all(tx, id)) expire(tx, r)
      }
      if (cmd.op === 'budget') {
        const { p, o } = current(tx, id)
        if (
          p.archivedAt !== null ||
          p.version !== cmd.version ||
          all(tx, id).some((r) => ['running', 'paused', 'interrupted'].includes(r.state))
        )
          throw new ResearchError('请先结束未完成的运行并刷新项目')
        if (cmd.amount < o.budget.settledJpy + o.budget.reservedJpy || cmd.amount === p.budgetJpy)
          throw new ResearchError('请填写新的预算，不能低于已用及预留金额之和')
        const at = Math.max(clock(), p.updatedAt + 1)
        tx.update(projects)
          .set({ budgetJpy: cmd.amount, version: p.version + 1, updatedAt: at })
          .where(eq(projects.id, id))
          .run()
        invalidate(tx, id, new Date(at).toISOString())
        tx.insert(budgetChanges)
          .values({
            id: rid,
            projectId: id,
            prior: p.budgetJpy,
            amount: cmd.amount,
            version: cmd.version,
            at,
          })
          .run()
        return false
      }
      if (cmd.op === 'decide') {
        const r = get(tx, id, rid)
        expire(tx, r)
        if (r.state !== 'pending') return false
        if (project(tx, id).archivedAt !== null) throw new ResearchError('项目已归档')
        r.decision = { choice: cmd.choice, at: clock() }
        if (cmd.choice !== 'approve') {
          r.state = cmd.choice === 'reject' ? 'declined' : 'withdrawn'
          save(tx, r, clock())
          return false
        }
        const reason = check(tx, r)
        if (reason) throw new ResearchError(reason)
        if (all(tx, id).some((x) => x.state === 'running'))
          throw new ResearchError('已有运行正在执行')
        r.state = 'running'
        save(tx, r, clock())
        return 0
      }
      if (cmd.op === 'resume' || cmd.op === 'retry') {
        const r = get(tx, id, rid)
        if (r.grant.price !== 0) throw new ResearchError('仅支持继续免费检索')
        if (cmd.round < r.round) return false
        const retry = cmd.op === 'retry'
        if (retry && r.round >= 10) throw new ResearchError('重试已达上限，请重新申请研究')
        if (
          cmd.round !== r.round ||
          (retry ? r.state !== 'partial' : !['interrupted', 'paused'].includes(r.state))
        )
          throw new ResearchError('运行状态已变更，请刷新')
        if (all(tx, id).some((x) => x.state === 'running'))
          throw new ResearchError('已有运行正在执行')
        const reason = check(tx, r)
        if (reason) throw new ResearchError(reason)
        for (const task of r.tasks)
          if (task.state === 'active' || (retry && task.state === 'failed')) {
            task.error = ''
            task.state = 'waiting'
          }
        r.round++
        r.state = 'running'
        r.reason = ''
        delete r.report
        save(tx, r, clock())
        return r.round
      }
      if (cmd.op === 'pause') {
        const r = get(tx, id, rid)
        if (r.grant.price !== 0) throw new ResearchError('仅支持暂停免费检索')
        if (r.state === 'running' && r.round === cmd.round) {
          r.state = 'paused'
          r.reason = '已暂停，继续前请核对剩余任务与检索词。'
          save(tx, r, clock())
        }
        return false
      }
      if (cmd.op === 'revoke') {
        const r = get(tx, id, rid)
        if (cmd.round !== r.round) throw new ResearchError('运行轮次已变更，请刷新后撤销')
        if (r.grant.tool !== 'learn') throw new ResearchError('非 MCP 授权')
        if (['running', 'paused', 'interrupted'].includes(r.state)) {
          r.state = 'revoked'
          r.reason = '已撤销 Microsoft Learn 访问，迟到结果不再采纳。'
          save(tx, r, clock())
        }
        return false
      }
      if (cmd.op === 'cancel') {
        const r = get(tx, id, rid)
        if (r.round !== cmd.round) throw new ResearchError('运行轮次已变更，请刷新后取消')
        if (['running', 'paused', 'interrupted'].includes(r.state)) {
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
        state: cmd.review ? 'pending' : 'running',
        decision: cmd.review ? undefined : { choice: 'approve', at: now },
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
      return cmd.review ? false : 0
    })
    if (start !== false) launch(id, rid, start)
    if ((cmd.op === 'cancel' || cmd.op === 'pause') && get(db, id, rid).round === cmd.round)
      active.get(rid)?.abort()
    if (cmd.op === 'revoke' && get(db, id, rid).state === 'revoked') active.get(rid)?.abort()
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
