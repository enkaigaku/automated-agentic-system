import { Approvals, tools } from './Approvals'
import { Report } from './Report'
import { Checks } from './Checks'
import { useState, useEffect, useRef } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Library, Play, RefreshCw, Search } from 'lucide-react'
import { z } from 'zod'
import {
  taskStatus,
  researchView,
  type Run,
  type ResearchView,
  type Source,
  type Plan,
} from '@research/planning'
import { time } from '../projects/Common'
import { EvidenceList } from './Evidence'
import './research.css'

export async function loadResearch(id: string, command?: unknown) {
  const res = await fetch(
    '/api/projects/' + id + '/research',
    command
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(command),
        }
      : { cache: 'no-store' },
  )
  if (res.status === 403) throw Error('请求被拒绝，请从本机地址打开')
  const data: unknown = await res.json().catch(() => {
    throw Error('服务响应异常，请刷新后核对运行记录')
  })
  if (!res.ok) throw Error(z.object({ message: z.string() }).parse(data).message)
  return researchView.parse(data)
}

type Send = (body?: unknown) => Promise<void>
const blank: Source = { title: '', url: '', text: '', locator: '' }

function Launch({
  view,
  plan,
  send,
  busy,
}: {
  view: ResearchView
  plan: Plan
  send: Send
  busy: boolean
}) {
  const tasks = plan.content.questions.flatMap((q) => q.tasks)
  const [tool, select] = useState('local')
  const [sources, set] = useState([blank])
  const [queries, update] = useState(tasks.map((t) => t.materials.slice(0, 300)))
  const [parallel, team] = useState(false)
  const [consent, agree] = useState(false)
  const [runId] = useState(() => crypto.randomUUID())
  if (tasks.length > 80) return <p>一次研究最多支持 80 个任务，请在规划页拆分并重新确认。</p>
  return (
    <form
      className="panel research-box"
      onChange={(e) => {
        if (e.target instanceof HTMLElement && e.target.id !== 'authorize-run') agree(false)
      }}
      onSubmit={(e) => {
        e.preventDefault()
        void send({
          op: 'start',
          parallel: parallel || undefined,
          review: e.nativeEvent.submitter?.id === 'submit-approval' ? true : undefined,
          basis: view.basis,
          runId,
          tool,
          queries,
          sources: tool === 'local' ? sources : [],
          consent,
          price: 0,
          limit: 0,
        })
      }}
    >
      <h2>
        <Search size={20} />
        按计划 v{plan.version} 执行
      </h2>
      <label>
        资料来源
        <select value={tool} onChange={(e) => select(e.target.value)}>
          {Object.entries(tools)
            .filter(
              ([k]) =>
                k === 'local' ||
                !(__RESEARCH_DEV__ && import.meta.env.VITE_RESEARCH_OS_MODE === 'mock'),
            )
            .map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
        </select>
      </label>
      {tool === 'local' && (
        <>
          <small>粘贴原文并标注出处。检索词用空格分隔，匹配任一词即可。链接仅用于回溯。</small>
          {sources.map((source, i) => (
            <fieldset key={i}>
              <legend>资料 {i + 1}</legend>
              {(['title', 'url', 'locator', 'text'] as const).map((field) => {
                const props = {
                  required: true,
                  value: source[field],
                  maxLength: field === 'url' ? 2048 : field === 'text' ? 5000 : 300,
                  onChange: (e: { target: { value: string } }) =>
                    set(sources.map((s, j) => (i === j ? { ...s, [field]: e.target.value } : s))),
                }
                return (
                  <label key={field}>
                    {
                      {
                        title: '资料标题',
                        url: '原文网址',
                        locator: '页码、行号或段落',
                        text: '原文摘录',
                      }[field]
                    }
                    {field === 'text' ? (
                      <textarea {...props} rows={3} />
                    ) : (
                      <input
                        {...props}
                        type={field === 'url' ? 'url' : 'text'}
                        placeholder={field === 'url' ? 'https://' : undefined}
                      />
                    )}
                  </label>
                )
              })}
              <label>
                转载自（选填原始网址）
                <input
                  type="url"
                  maxLength={2048}
                  value={source.original ?? ''}
                  placeholder="https://"
                  onChange={(e) =>
                    set(
                      sources.map((s, j) =>
                        i === j ? { ...s, original: e.target.value || undefined } : s,
                      ),
                    )
                  }
                />
              </label>
              {sources.length > 1 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    set(sources.filter((_, j) => j !== i))
                    agree(false)
                  }}
                >
                  移除此条
                </button>
              )}
            </fieldset>
          ))}
          {sources.length < 30 && (
            <button
              className="secondary"
              type="button"
              onClick={() => {
                set([...sources, blank])
                agree(false)
              }}
            >
              添加资料
            </button>
          )}
        </>
      )}
      <h3>任务检索词</h3>
      {tasks.map((t, i) => (
        <label key={t.id}>
          {i + 1}. {t.action}
          <input
            aria-label={'检索词 ' + (i + 1)}
            required
            maxLength={300}
            value={queries[i]}
            onChange={(e) => update(queries.map((q, j) => (j === i ? e.target.value : q)))}
          />
        </label>
      ))}
      <small>
        {tool === 'local'
          ? '仅在本机处理，不发送数据。'
          : tool === 'learn'
            ? '仅向 learn.microsoft.com 发送以上检索词，通过 MCP 调用 microsoft_docs_search，读取公开文档摘录。'
            : '仅向 ' + tool + '.wikipedia.org 发送以上检索词，读取公开导语。'}
        最多 {tasks.length} 次检索，共 0 日元。未授权其他工具。
      </small>
      <label className="research-check">
        <input type="checkbox" checked={parallel} onChange={(e) => team(e.target.checked)} />
        双路并行调研（共享额度）
      </label>
      <label className="research-check">
        <input
          id="authorize-run"
          type="checkbox"
          checked={consent}
          onChange={(e) => agree(e.target.checked)}
        />
        我同意本次检索与读取范围
      </label>
      <button className="primary" disabled={busy || !consent}>
        <Play size={16} />
        启动研究
      </button>
      <button id="submit-approval" className="secondary" disabled={busy || !consent}>
        提交待审批
      </button>
    </form>
  )
}

const labels = {
  pending: '待审批',
  declined: '已拒绝',
  withdrawn: '已撤回',
  expired: '已过期',
  revoked: '已撤销访问',
  paused: '已暂停',
  running: '执行中',
  cancelled: '已取消',
  interrupted: '已中断',
  blocked: '已停止',
  partial: '部分失败',
  completed: '已完成',
}
function History({ r, send, busy }: { r: Run; send: Send; busy: boolean }) {
  const done = r.tasks.filter((t) => t.state === 'done').length
  return (
    <article className="panel research-box">
      <div className="research-line">
        <h2>
          计划 v{r.plan.version} · {labels[r.state]}
        </h2>
        <small>{time(new Date(r.created).toISOString())}</small>
      </div>
      <small>
        {tools[r.grant.tool]} · {r.calls} 次检索 · 已用 {r.spent} 日元 · {done}/{r.tasks.length}{' '}
        项完成
      </small>
      {r.grant.parallel && <small>计划 v{r.plan.version} → 双路调研 → 本地核查 → 引用写作</small>}
      <progress max={r.tasks.length} value={done} />
      {r.reason && <p>{r.reason}</p>}
      {!!r.round && (
        <small>
          第 {r.round + 1} 轮 · {r.recovery === 'session' ? '会话已核对' : '从检查点继续'}
        </small>
      )}
      {r.state === 'partial' && r.grant.price === 0 && r.round < 10 && (
        <details>
          <summary>重试失败任务</summary>
          <p>{tools[r.grant.tool]} · 只向原工具重发以下检索词，0 日元。</p>
          {r.tasks
            .filter((t) => t.state === 'failed')
            .map((t) => (
              <p key={t.id}>{t.query}</p>
            ))}
          <button
            className="primary"
            disabled={busy}
            onClick={() => void send({ op: 'retry', round: r.round, runId: r.id, consent: true })}
          >
            授权重试失败项
          </button>
        </details>
      )}
      {r.state === 'running' && r.grant.price === 0 && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void send({ op: 'pause', runId: r.id, round: r.round })}
        >
          暂停运行
        </button>
      )}
      {r.grant.price === 0 && ['interrupted', 'paused'].includes(r.state) && (
        <details>
          <summary>继续研究</summary>
          <p>
            {tools[r.grant.tool]} · 原上限 {r.grant.limit}{' '}
            日元。仅继续未完成任务，在途的免费检索可能再次发送。
          </p>
          {r.tasks
            .filter((t) => t.state === 'waiting' || t.state === 'active')
            .map((t) => (
              <p key={t.id}>{t.query}</p>
            ))}
          <button
            className="primary"
            disabled={busy}
            onClick={() => void send({ op: 'resume', runId: r.id, round: r.round, consent: true })}
          >
            确认范围并继续
          </button>
        </details>
      )}
      {['running', 'paused', 'interrupted'].includes(r.state) && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void send({ op: 'cancel', runId: r.id, round: r.round })}
        >
          取消运行
        </button>
      )}
      {r.grant.tool === 'learn' && ['running', 'paused', 'interrupted'].includes(r.state) && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void send({ op: 'revoke', runId: r.id, round: r.round })}
        >
          撤销 MCP 访问
        </button>
      )}
      {r.tasks.map((t) => (
        <div className="research-line" key={t.id}>
          <span>{t.action}</span>
          <small>
            {taskStatus(r, t.state)} · 尝试 {t.attempts} 次 ·{' '}
            {r.records.filter((a) => a.task === t.id).length} 条 {t.error}
          </small>
        </div>
      ))}
      {r.events.some((e) => e.kind === 'denied') && (
        <p role="status">资料含类似指令的文字，仅作为文本保存，未授予工具权限。</p>
      )}
      <details>
        <summary>运行记录</summary>
        <small>{r.id}</small>
        {r.grant.tool === 'learn' && <p>learn.microsoft.com/api/mcp · microsoft_docs_search</p>}
        {r.tasks.map((t) => (
          <p key={t.id}>
            {t.action} · {t.query}
          </p>
        ))}
        {r.events.map((e) => (
          <p key={e.id}>
            {time(new Date(e.at).toISOString())} · {r.tasks.find((t) => t.id === e.task)?.action} ·{' '}
            调研实例 {e.instance.slice(0, 8)} ·{' '}
            {{ saved: '保存', permit: '许可', denied: '指令样式文本', error: '失败' }[e.kind]}
          </p>
        ))}
      </details>
      <Report run={r} />
      <Checks r={r} />
      <EvidenceList r={r} />
    </article>
  )
}

export function Research({ id, initial }: { id: string; initial: ResearchView }) {
  const [view, set] = useState(initial),
    [busy, lock] = useState(false),
    [error, warn] = useState('')
  const running = view.runs.some((r) => r.state === 'running')
  const seq = useRef(0)
  async function send(body?: unknown) {
    const n = ++seq.current
    if (body) lock(true)
    try {
      const next = await loadResearch(id, body)
      if (n === seq.current) {
        set(next)
        warn('')
      }
    } catch (e) {
      if (n === seq.current) warn(e instanceof Error ? e.message : '读取失败，请刷新核对')
    } finally {
      if (body) lock(false)
    }
  }
  useEffect(() => {
    if (!running || busy) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    function poll() {
      const n = ++seq.current
      void loadResearch(id)
        .then((v) => {
          if (!stopped && n === seq.current) {
            set(v)
            warn('')
          }
        })
        .catch(() => {
          if (!stopped && n === seq.current) {
            warn('连接中断，正在重试。')
            timer = setTimeout(poll, 2200)
          }
        })
    }
    timer = setTimeout(poll, 1200)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [running, id, view, busy])
  return (
    <main className="research">
      <Link className="back" to="/projects/$projectId" params={{ projectId: id }}>
        <ArrowLeft size={17} />
        {view.name}
      </Link>
      <div className="title">
        <h1>研究执行</h1>
        <button className="secondary" disabled={busy} onClick={() => void send()}>
          <RefreshCw size={16} />
          刷新
        </button>
      </div>
      {!!view.unreadable.length && (
        <p role="alert">以下记录受损，请检查备份后再启动研究。{view.unreadable.join('、')}</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="research-grid">
        <section>
          <div className="research-line">
            <h2>
              <Library size={20} />
              研究记录
            </h2>
            <small>可用 {view.available ?? '—'} 日元</small>
          </div>
          {!view.runs.length && (
            <div className="panel research-box">
              <p>尚无研究记录</p>
              <small>启动后可在这里查看进度、费用和已保存的资料。</small>
            </div>
          )}
          {view.runs
            .filter((r) => !r.grant.review || r.decision?.choice === 'approve')
            .map((r) => (
              <History key={r.id} r={r} send={send} busy={busy} />
            ))}
        </section>
        <aside>
          <Link className="back" to="/projects/$projectId/planning" params={{ projectId: id }}>
            查看研究规划 →
          </Link>
          <Approvals key={view.basis.projectVersion} view={view} busy={busy} send={send} />
          {view.archived ? (
            <p>已归档，仅可查阅历史记录。</p>
          ) : !view.plan ? (
            <p>请先确认最新研究计划。</p>
          ) : (
            !running && (
              <Launch
                key={JSON.stringify(view.basis) + '-' + view.runs.length}
                view={view}
                plan={view.plan}
                send={send}
                busy={busy}
              />
            )
          )}
        </aside>
      </div>
    </main>
  )
}
