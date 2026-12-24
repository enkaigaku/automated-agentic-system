import { Link, useBlocker } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, FileText, ListTree, RotateCw, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  active,
  PlanningError,
  planBasisSchema,
  type Basis,
  type Content,
  type Overview,
  type Plan,
  type Quote,
} from '@research/planning'
import type { Project } from '@research/projects'
import { get } from '../projects/api'
import { Confirm, time } from '../projects/Common'
import { read, readRequest, send } from './api'
import { clear, persist, recover, type Command } from './pending'
import { ConfirmPlan, Preview } from './Confirm'
import { BudgetCard, Ledger } from './Ledger'
import { History, InputComparison, Inputs, Questions, status } from './History'
import { Editor } from './Editor'
import './planning.css'

const fields = { objective: '研究目标', scope: '研究范围', budgetJpy: '项目预算' }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const key = () => crypto.randomUUID()
type Draft = { basis: Basis; content: Content; original: Plan }
type Snapshot = { project: Project; overview: Overview }

export async function snapshot(id: string): Promise<Snapshot> {
  const [project, overview] = await Promise.all([get(id), read(id)])
  if (project.id !== id || project.version !== overview.basis.projectVersion)
    throw new Error('项目已更新，请重新读取。')
  return { project, overview }
}

function restored(id: string, o: Overview) {
  const c = recover(id)
  if (c?.op === 'authorize' && o.requests.some((r) => r.quote.quoteId === c.quote.quoteId))
    return null
  return c
}

export function PlanningPage({ initial }: { initial: Snapshot }) {
  const id = initial.project.id
  const [{ project, overview: o }, setData] = useState(initial)
  const [pending, setPending] = useState(() => restored(id, initial.overview))
  const [draft, setDraft] = useState<Draft | undefined>(() => {
    if (pending?.op !== 'save') return
    const original = o.versions.find((v) => v.version === pending.body.basis.plan.version)
    if (original) return { original, basis: pending.body.basis, content: pending.body.content }
  })
  const [selected, choose] = useState<number>()
  const [discard, setDiscard] = useState(false)
  const [confirming, setConfirming] = useState<{ basis: Basis; plan: Plan }>()
  const [quote, setQuote] = useState<Quote>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [outdated, setOutdated] = useState(false)
  const seq = useRef(0),
    writing = useRef(false)
  const current = o.basis.plan ? o.versions[0] : undefined
  const plan = selected ? o.versions.find((v) => v.version === selected) : current
  const archived = !!project.archivedAt
  const locked = busy || !!pending
  const dirty = !!draft && !same(draft.content, draft.original.content)
  const protectedPage = dirty || locked
  const blocked = useBlocker({
    shouldBlockFn: () => protectedPage,
    enableBeforeUnload: protectedPage,
    withResolver: true,
  })
  const stale = !!draft && (!same(draft.basis, o.basis) || archived)
  const watching = o.requests.some((r) => active(r.result) || r.billing === 'pending')
  const eligible =
    o.availability.enabled &&
    !archived &&
    !o.missingFields.length &&
    !o.budget.blockedBy.some((x) => x !== 'INSUFFICIENT')
  const refresh = useCallback(async () => {
    const n = ++seq.current
    try {
      const next = await snapshot(id)
      if (seq.current !== n) return
      setData(next)
      setOutdated(false)
      return next.overview
    } catch {
      if (seq.current === n) setOutdated(true)
    }
  }, [id])
  useEffect(() => {
    const cached = recover(id)
    if (
      cached?.op === 'authorize' &&
      initial.overview.requests.some((r) => r.quote.quoteId === cached.quote.quoteId)
    )
      clear(cached)
  }, [id, initial])
  useEffect(() => {
    function update() {
      if (!document.hidden && !writing.current) void refresh()
    }
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    const timer = watching ? setInterval(update, 2000) : undefined
    return () => {
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
      clearInterval(timer)
    }
  }, [refresh, watching])

  async function submit(c: Command) {
    if (writing.current) return
    writing.current = true
    seq.current++
    setBusy(true)
    setError('')
    setNotice('')
    setPending(c)
    setOffline(!persist(c))
    setQuote(undefined)
    setConfirming(undefined)
    try {
      const receipt = await send(c)
      clear(c)
      setPending(null)
      if ('softLimitJpy' in receipt) {
        setQuote(receipt)
        return
      }
      if (c.op === 'save' || c.op === 'confirm') {
        setDraft(undefined)
        choose(undefined)
      }
      if (c.op === 'authorize') choose(undefined)
      setNotice(
        {
          save: '草稿已保存',
          confirm: '计划已确认，未启动研究。',
          authorize: '授权已提交',
          revoke: '授权已撤销',
          reconcile: '已提交核对请求',
          decline: '已拒绝报价，未产生费用。',
          quote: '',
        }[c.op],
      )
      if ('requestId' in receipt) {
        try {
          await readRequest(id, receipt.requestId)
        } catch {
          setNotice('操作已提交，详情读取失败。可刷新查看最新记录。')
        }
      }
      await refresh()
    } catch (e) {
      const known = e instanceof PlanningError && e.code !== 'RESULT_UNKNOWN'
      if (known) {
        clear(c)
        setPending(null)
      }
      setError(e instanceof PlanningError ? e.message : '提交结果未知，请核对原请求。')
      if (known && e.status === 409) await refresh()
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  async function retry(c: Command) {
    if (c.op !== 'authorize') {
      await submit(c)
      return
    }
    if (writing.current) return
    writing.current = true
    setBusy(true)
    const fresh = await refresh()
    if (fresh) {
      if (fresh.requests.some((r) => r.quote.quoteId === c.quote.quoteId)) {
        clear(c)
        setPending(null)
        setNotice('已找到原请求，未重复授权。')
        setError('')
      } else setQuote(c.quote)
    }
    writing.current = false
    setBusy(false)
  }
  function cancelEdit() {
    if (dirty) setDiscard(true)
    else setDraft(undefined)
  }
  function requestQuote() {
    void submit({ id, key: key(), op: 'quote', body: o.basis })
  }
  const title = plan ? '重新生成' : '获取报价'
  return (
    <main className="planning">
      <Link className="back" to="/projects/$projectId" params={{ projectId: id }}>
        <ArrowLeft />
        {project.name}
      </Link>
      <div className="title">
        <h1>研究规划</h1>
        <div className="actions">
          {(current?.confirmedAt || archived) && !draft && (
            <Link
              className="secondary"
              to="/projects/$projectId/research"
              params={{ projectId: id }}
            >
              研究执行
            </Link>
          )}
          <button
            className="secondary refresh"
            aria-label="刷新规划"
            disabled={busy}
            onClick={() => void refresh()}
          >
            <RotateCw />
          </button>
          {!archived && (
            <button
              className="primary"
              onClick={requestQuote}
              disabled={!eligible || locked || !!draft || outdated || !!selected}
            >
              <Sparkles />
              {title}
            </button>
          )}
        </div>
      </div>
      {archived && (
        <p className="plan-warning">项目已归档，计划与历史版本只读。未结费用仍可核对。</p>
      )}
      {notice && (
        <p role="status" className="success">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="plan-warning">
          {error}
        </p>
      )}
      {busy && <p role="status">正在处理…</p>}
      {offline && locked && (
        <p role="alert" className="plan-warning">
          暂存不可用，刷新页面可能丢失核对信息。
        </p>
      )}
      {outdated && (
        <div role="alert" className="plan-warning">
          最新状态读取失败，已保留当前内容。
          <button className="plan-link" onClick={() => void refresh()}>
            重试读取
          </button>
        </div>
      )}
      {pending && !busy && (
        <div className="plan-warning">
          操作待核对。核对前请勿重新提交。
          <button className="plan-link" onClick={() => void retry(pending)}>
            核对提交结果
          </button>
          {pending.op === 'authorize' && (
            <button
              className="plan-link"
              onClick={() => {
                clear(pending)
                setPending(null)
                setError('')
                setNotice('已停止重试。此操作不会撤销已送达的授权，请查看生成记录。')
                void refresh()
              }}
            >
              停止重试
            </button>
          )}
        </div>
      )}
      <div className="plan-grid">
        <div className="plan-stack">
          {!archived && (!o.availability.enabled || !!o.missingFields.length || !eligible) && (
            <section className="plan-warning">
              {!!o.missingFields.length && (
                <p>
                  请补齐{o.missingFields.map((x) => fields[x]).join('、')}。
                  <Link to="/projects/$projectId" params={{ projectId: id }}>
                    返回项目 <ArrowRight />
                  </Link>
                </p>
              )}
              {o.availability.reason && <p>{o.availability.reason}</p>}
              {o.budget.blockedBy.some((x) => ['UNKNOWN', 'ACTIVE', 'ANOMALY'].includes(x)) && (
                <p>请先核对下方生成记录。处理完当前请求后才能再次授权。</p>
              )}
            </section>
          )}
          {!archived && o.budget.shortfallJpy > 0 && (
            <p className="plan-warning">项目预算存在缺口，请先调整预算。</p>
          )}
          {draft ? (
            <section className="panel plan-box">
              <h2>
                <FileText />
                编辑计划 v{draft.original.version}
              </h2>
              <p className="plan-help">
                {draft.original.confirmedAt
                  ? '保存实质修改将创建新的未确认版本。'
                  : '保存只更新当前草稿。'}
              </p>
              {stale && (
                <section className="plan-warning" role="alert">
                  项目或计划已更新，以下输入仍保留。请对照最新资料后再决定是否放弃修改。
                  <details>
                    <summary>对照最新内容</summary>
                    <Inputs input={project} />
                    {current && <Questions content={current.content} />}
                  </details>
                </section>
              )}
              <Editor
                value={draft.content}
                change={(content) => setDraft({ ...draft, content })}
                disabled={locked}
                stale={stale || outdated}
                onCancel={cancelEdit}
                onSave={(content) =>
                  void submit({
                    op: 'save',
                    id,
                    key: key(),
                    body: { basis: planBasisSchema.parse(draft.basis), content },
                  })
                }
              />
            </section>
          ) : plan ? (
            <section className="panel plan-box">
              <div className="plan-row">
                <h2>
                  <ListTree />
                  计划 v{plan.version} <span className="plan-badge">{status[plan.status]}</span>
                </h2>
                {current === plan && !archived && (
                  <div className="actions">
                    <button
                      className="secondary"
                      disabled={locked || outdated}
                      onClick={() =>
                        setDraft({ basis: o.basis, original: plan, content: plan.content })
                      }
                    >
                      编辑计划
                    </button>
                    {!plan.confirmedAt && (
                      <button
                        className="primary"
                        disabled={locked || outdated}
                        onClick={() => setConfirming({ basis: o.basis, plan })}
                      >
                        确认计划
                      </button>
                    )}
                  </div>
                )}
              </div>
              <p className="plan-help">
                {plan.source === 'ai' ? 'AI 生成' : '手动修改'} · 项目 v{plan.projectVersion} · 修订{' '}
                {plan.revision} · 创建于 {time(plan.createdAt)} · 保存于 {time(plan.savedAt)}
                {plan.confirmedAt && ' · 确认于 ' + time(plan.confirmedAt)}
              </p>
              {selected && (
                <button className="plan-link" onClick={() => choose(undefined)}>
                  返回当前规划
                </button>
              )}
              <Inputs input={plan.input} />
              {plan.status === 'outdated' && (
                <InputComparison saved={plan.input} latest={project} />
              )}
              <Questions content={plan.content} />
            </section>
          ) : (
            <section className="panel plan-box">
              <h2>
                <FileText />
                研究资料
              </h2>
              <Inputs input={project} />
              <div className="unplanned">
                <ListTree aria-hidden="true" />
                <h2>
                  {archived
                    ? '没有当前计划'
                    : o.versions.length
                      ? '需要重新规划'
                      : '还没有研究计划'}
                </h2>
                <p>
                  {archived
                    ? '请在版本历史中查看已有记录。'
                    : o.versions.length
                      ? '研究资料已更改，原计划只读。请重新获取报价并授权。'
                      : !o.availability.enabled
                        ? '模型通道暂不可用。请按页面提示检查服务端配置，恢复后再获取报价。'
                        : '获取报价后可核对外发内容和预算。只有明确授权后才会生成研究问题和任务。'}
                </p>
              </div>
            </section>
          )}
          <Ledger
            rows={o.requests}
            archived={archived}
            locked={locked || !!draft}
            act={(op, target) => void submit({ op, target, id, key: key() })}
          />
        </div>
        <aside className="plan-stack">
          <BudgetCard budget={o.budget} />
          <History
            versions={o.versions}
            selected={plan?.version}
            choose={choose}
            disabled={locked || !!draft}
          />
        </aside>
      </div>
      {quote && (
        <Preview
          key={quote.quoteId}
          quote={quote}
          project={project.name}
          budget={o.budget}
          disabled={busy}
          retry={pending?.op === 'authorize'}
          stale={outdated || archived || !o.availability.enabled || !same(quote.basis, o.basis)}
          cancel={() => {
            if (busy) return
            if (pending) setQuote(undefined)
            else void submit({ op: 'decline', id, key: key(), target: quote.quoteId })
          }}
          confirm={() =>
            void submit(
              pending?.op === 'authorize'
                ? pending
                : {
                    id,
                    key: key(),
                    op: 'authorize',
                    quote,
                    body: { riskVersion: quote.riskVersion, acceptOverrun: true },
                  },
            )
          }
        />
      )}
      {confirming && (
        <ConfirmPlan
          plan={confirming.plan}
          disabled={locked}
          stale={!same(confirming.basis, o.basis) || archived || outdated}
          cancel={() => setConfirming(undefined)}
          confirm={() =>
            void submit({
              id,
              key: key(),
              op: 'confirm',
              body: planBasisSchema.parse(confirming.basis),
            })
          }
        />
      )}
      {discard && (
        <Confirm
          title="放弃未保存的修改？"
          confirm="放弃修改"
          onCancel={() => setDiscard(false)}
          onConfirm={() => {
            setDraft(undefined)
            setDiscard(false)
          }}
        >
          <p>已保存的版本将保留。</p>
        </Confirm>
      )}
      {blocked.status === 'blocked' && (
        <Confirm
          title="离开当前页面？"
          confirm={pending ? '离开页面' : '放弃修改'}
          onCancel={blocked.reset}
          onConfirm={blocked.proceed}
        >
          <p>
            {pending ? '操作结果尚未核对，离开不会撤销已提交的请求。' : '尚未保存的内容将丢失。'}
          </p>
        </Confirm>
      )}
    </main>
  )
}
