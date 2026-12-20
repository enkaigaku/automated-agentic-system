import { Check, Clock3, ListTree } from 'lucide-react'
import type { Content, Plan } from '@research/planning'
import { time } from '../projects/Common'

export const status = {
  draft: '草稿',
  confirmed: '已确认',
  historical: '历史版本',
  outdated: '已失效',
  archived: '已归档',
}

type ResearchInput = { topic: string; objective: string | null; scope: string | null }
const inputFields = { topic: '研究主题', objective: '研究目标', scope: '研究范围' } as const

export function InputComparison({
  saved,
  latest,
}: {
  saved: ResearchInput
  latest: ResearchInput
}) {
  const changes = (['topic', 'objective', 'scope'] as const).filter((k) => saved[k] !== latest[k])
  return (
    <div className="plan-warning">
      <p>
        {changes.length
          ? changes.map((k) => inputFields[k]).join('、') + '已变更'
          : '研究资料曾经变更，恢复原文后仍需重新规划。'}
      </p>
      <details>
        <summary>查看当前研究资料</summary>
        <Inputs input={latest} />
      </details>
    </div>
  )
}

export function Inputs({ input }: { input: ResearchInput }) {
  return (
    <dl className="plan-inputs">
      {(['topic', 'objective', 'scope'] as const).map((key) => (
        <div key={key}>
          <dt>{inputFields[key]}</dt>
          <dd>{input[key] ?? '待补充'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Questions({ content }: { content: Content }) {
  return (
    <div className="question-list">
      {content.questions.map((q, i) => (
        <article key={q.id}>
          <div className="question-title">
            <span>{String(i + 1).padStart(2, '0')}</span>
            <h3>{q.question}</h3>
          </div>
          {q.tasks.map((t, j) => (
            <section key={t.id} className="study-task">
              <small>
                任务 {i + 1}.{j + 1}
              </small>
              <strong>{t.action}</strong>
              <dl>
                <div>
                  <dt>研究方法</dt>
                  <dd>{t.method}</dd>
                </div>
                <div>
                  <dt>所需资料</dt>
                  <dd>{t.materials}</dd>
                </div>
              </dl>
            </section>
          ))}
        </article>
      ))}
    </div>
  )
}

export function History({
  versions,
  selected,
  choose,
  disabled,
}: {
  versions: Plan[]
  selected?: number
  choose: (v?: number) => void
  disabled: boolean
}) {
  return (
    <section className="panel plan-box">
      <h2>
        <Clock3 />
        版本历史
      </h2>
      {!versions.length && <p className="plan-help">首次生成后，计划版本会在这里保留。</p>}
      {versions.map((v) => (
        <button
          key={v.version}
          className="plan-version"
          disabled={disabled}
          aria-pressed={selected === v.version}
          onClick={() => choose(['confirmed', 'draft'].includes(v.status) ? undefined : v.version)}
        >
          <span>
            <strong>
              v{v.version} · {status[v.status]}
            </strong>
            <small>
              {time(v.savedAt)} · {v.source === 'ai' ? 'AI 生成' : '手动修改'}
            </small>
          </span>
          {selected === v.version ? <Check /> : <ListTree />}
        </button>
      ))}
    </section>
  )
}
