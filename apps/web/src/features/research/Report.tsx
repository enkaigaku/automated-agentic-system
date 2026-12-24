import { tryReport, library, type Run } from '@research/planning'
import { References } from './Checks'

export function Report({ run }: { run: Run }) {
  if (run.state === 'running') return null
  const report = run.report ?? tryReport(run)
  if (!report) return <p role="alert">暂时无法整理报告，运行记录和证据仍可查阅。</p>
  const { items } = library(run.records)
  return (
    <section className="report">
      <h2>{run.state === 'completed' ? '研究报告' : '阶段报告'}</h2>
      <small>
        计划 v{report.planVersion} · {report.sections.length} 个问题 · 本地整理
      </small>
      {report.sections.map((s, i) => (
        <section key={i}>
          <h3>
            {i + 1}. {s.question}
          </h3>
          {!!s.analysis.length && <h4>根据原文计算</h4>}
          {s.analysis.map((line, j) => (
            <p key={j}>
              {line.text}
              <References ids={line.refs} items={items} />
            </p>
          ))}
          {!!s.facts.length && (
            <details open>
              <summary>原文摘录 · {s.facts.length}</summary>
              {s.facts.map((line) => (
                <blockquote key={line.refs[0]}>
                  {line.text}
                  <References ids={line.refs} items={items} />
                </blockquote>
              ))}
            </details>
          )}
          {!!s.gaps.length && <h4>限制与待核实项</h4>}
          {s.gaps.map((gap, j) => (
            <p key={j}>{gap}</p>
          ))}
        </section>
      ))}
    </section>
  )
}
