import { useState } from 'react'
import type { ResearchView } from '@research/planning'
import { time } from '../projects/Common'

export const tools = {
  local: '本地摘录',
  learn: 'Microsoft Learn · MCP 文档搜索 (learn.microsoft.com)',
  zh: '中文维基百科',
  en: '英文维基百科',
  ja: '日文维基百科',
}

const when = (at: number) => time(new Date(at).toISOString())

export function Approvals({
  view,
  send,
  busy,
}: {
  view: ResearchView
  send: (body: unknown) => Promise<void>
  busy: boolean
}) {
  const [key] = useState(() => crypto.randomUUID())
  const pending = view.runs.filter((r) => r.state === 'pending')
  return (
    <section className="panel research-box">
      <h2>审批与预算</h2>
      <small>
        项目总额 {view.total ?? '—'} 日元 · 待审批 {pending.length} 项
      </small>
      {pending.map((r) => (
        <fieldset key={r.id}>
          <legend>
            计划 v{r.plan.version} · {tools[r.grant.tool]}
          </legend>
          <p>
            {r.grant.parallel ? '双路并行 · ' : ''}仅限以下 {r.tasks.length} 次检索，上限{' '}
            {r.grant.limit} 日元。{when(r.created + 900000)} 到期。
          </p>
          {r.tasks.map((t) => (
            <p key={t.id}>
              {t.action} · {t.query}
            </p>
          ))}
          {r.grant.sources.map((s, i) => (
            <details key={i}>
              <summary>
                {s.title} · {s.locator}
              </summary>
              {s.url} {s.original} <p>{s.text}</p>
            </details>
          ))}
          {!view.archived &&
            (['approve', 'reject', 'withdraw'] as const).map((choice) => (
              <button
                type="button"
                className={choice === 'approve' ? 'primary' : 'secondary'}
                key={choice}
                disabled={busy}
                onClick={() => void send({ op: 'decide', runId: r.id, choice })}
              >
                {{ approve: '批准并执行', reject: '拒绝申请', withdraw: '撤回申请' }[choice]}
              </button>
            ))}
        </fieldset>
      ))}
      {!view.archived && (
        <details>
          <summary>调整总预算</summary>
          <form
            className="research-box"
            onSubmit={(e) => {
              e.preventDefault()
              void send({
                op: 'budget',
                runId: key,
                amount: Number(new FormData(e.currentTarget).get('amount')),
                version: view.basis.projectVersion,
              })
            }}
          >
            <label>
              新预算（日元）
              <input
                required
                name="amount"
                inputMode="numeric"
                pattern="[1-9][0-9]{0,8}"
                maxLength={9}
              />
            </label>
            <small>
              保存后，未派发的规划预留将释放，旧版待审批申请将失效。请先结束执行中或已暂停的研究。
            </small>
            <button className="secondary" disabled={busy}>
              确认调整
            </button>
          </form>
        </details>
      )}
      <details>
        <summary>授权与调整历史</summary>
        {view.changes.map((c) => (
          <p key={c.id}>
            {when(c.at)} · 预算 {c.prior ?? '—'} → {c.amount} 日元
          </p>
        ))}
        {view.runs
          .filter((r) => r.state !== 'pending')
          .map((r) => (
            <details key={r.id}>
              <summary>
                {when(r.decision?.at ?? r.created)} · v{r.plan.version} · {tools[r.grant.tool]} ·{' '}
                {
                  { approve: '已批准', reject: '已拒绝', withdraw: '已撤回', expire: '已过期' }[
                    r.decision?.choice ?? 'approve'
                  ]
                }
              </summary>
              <p>
                上限 {r.grant.limit} 日元 · {r.grant.queries.join(' / ')}
              </p>
            </details>
          ))}
        {view.planning.map((q) => (
          <p key={q.id}>
            {time(q.at)} · 规划 ·{' '}
            {{ authorized: '已授权', revoked: '已撤销', invalidated: '已失效' }[q.decision]} ·{' '}
            {q.cost ?? '待核对'} / {q.limit} 日元
          </p>
        ))}
        <small>每次规划须在研究规划页另行授权。</small>
      </details>
    </section>
  )
}
