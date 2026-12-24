import { checkQuestion, library, type Evidence, type Run } from '@research/planning'

export function References({ items, ids }: { items: Evidence[]; ids: string[] }) {
  return (
    <>
      {ids.map((id) => {
        const i = items.findIndex((x) => x.id === id)
        if (i < 0) return null
        return (
          <a key={id} href={'#source-' + id} title={items[i].title}>
            {' '}
            [{i + 1}]
          </a>
        )
      })}
    </>
  )
}

export function Checks({ r }: { r: Run }) {
  const { items } = library(r.records)
  return (
    <details className="checks">
      <summary>逐条核查</summary>
      <small>将统计表的完整百分比短句按地区、年份、指标和分母核对。其他摘录保留为待审原文。</small>
      {r.plan.content.questions.map((q) => {
        const result = checkQuestion(q, items)
        return (
          <section key={q.id}>
            <h3>{q.question}</h3>
            {result.metrics.map((m) => (
              <blockquote key={m.ref}>
                <strong>
                  {m.area} · {m.year} 年 · {m.value}%
                </strong>
                <p>分子 · {m.part}</p>
                <p>分母 · {m.base}</p>
                <p>
                  支持
                  <References items={items} ids={m.support} />
                </p>
                {!!m.against.length && (
                  <p>
                    反驳 · 同年数值冲突
                    <References items={items} ids={m.against} />
                  </p>
                )}
                {!!m.limits.length && (
                  <p>
                    限制 · 地区、指标或分母不同
                    <References items={items} ids={m.limits} />
                  </p>
                )}
              </blockquote>
            ))}
            {result.gaps.map((gap, i) => (
              <p key={i}>{gap}</p>
            ))}
            {!!result.unparsed.length && (
              <p>
                待复核原文
                <References items={items} ids={result.unparsed.map((s) => s.id)} />
              </p>
            )}
            {!!result.copies.length && (
              <p>
                转载 · 不作为独立支持
                <References items={items} ids={result.copies.map((s) => s.id)} />
              </p>
            )}
          </section>
        )
      })}
    </details>
  )
}
