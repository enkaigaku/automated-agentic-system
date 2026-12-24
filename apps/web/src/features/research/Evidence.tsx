import { ExternalLink } from 'lucide-react'
import { library, type Run } from '@research/planning'
import { time } from '../projects/Common'

export function EvidenceList({ r }: { r: Run }) {
  const { items, count } = library(r.records)
  if (!items.length) return <small>还没有匹配的原文。可核对检索词或补充资料。</small>
  return (
    <section className="library">
      <h3>证据库 · {items.length} 条证据</h3>
      <small>
        {count} 个独立出处 · {r.records.length} 次采集 · 按标注追溯
      </small>
      {items.map((x, i) => (
        <section key={x.id} id={'source-' + x.id}>
          <div className="research-line">
            <strong>
              [{i + 1}] {x.title}
            </strong>
            <small>{!x.origin ? '出处待核实' : x.copy ? '转载' : '直接来源'}</small>
          </div>
          <a href={x.url} target="_blank" rel="noopener noreferrer">
            {x.url} <ExternalLink size={14} />
          </a>
          {x.copy && x.origin && (
            <p>
              原始出处 ·{' '}
              <a href={x.origin} rel="noreferrer" target="_blank">
                {x.origin}
              </a>
            </p>
          )}
          <blockquote>{x.text}</blockquote>
          <small>
            {x.locator} · 首次获取 {time(new Date(x.at).toISOString())}
          </small>
          <details>
            <summary>采集路径 · {x.hits.length} 次</summary>
            {x.hits.map((hit) => (
              <p key={hit.id}>
                {r.tasks.find((t) => t.id === hit.task)?.action} ·{' '}
                {time(new Date(hit.at).toISOString())} · 事件 {hit.event}
              </p>
            ))}
          </details>
        </section>
      ))}
    </section>
  )
}
