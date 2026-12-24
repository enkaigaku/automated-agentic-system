import type { Content } from './contracts'
import type { Evidence } from './evidence'

type Question = Content['questions'][number]
type Observation = {
  year: number
  area: string
  part: string
  base: string
  value: number
  ref: string
}
type Change = { from: Observation; to: Observation; delta: number; refs: string[] }

function observation(e: Evidence): Observation | null {
  if (!e.origin || e.copy) return null
  const text = e.text.normalize('NFKC').replace(/\s/g, '')
  // Restrict the grammar after NFKC. Only a single declarative row qualifies.
  const match =
    /^([\p{Script=Han}A-Za-z]{1,40})((?:19|20)\d\d)年([\p{Script=Han}A-Za-z0-9-]{1,70})占([\p{Script=Han}A-Za-z0-9-]{1,90})的(\d{1,3}(?:\.\d{1,6})?)%[。.]?$/u.exec(
      text,
    )
  if (!match || Number(match[5]) > 100) return null
  const [, area, , part, base] = match
  if (
    /占|(?:19|20)\d\d年|预计|预估|估计|预测|预期|可能|否认|并非|不是|没有|声称|传闻|转载|据称|据报道|据悉|据统计|报道指出|假设|如果|有望|计划|推测/.test(
      area + part + base,
    )
  )
    return null
  // A comparison that qualifies an age group belongs to the population name.
  const predicate = part
    .replace(/(?:不低于|不高于|低于|高于|超过|不足|不到|至少|约)\d+岁/g, '')
    .replace(/未成年/g, '')
  if (
    /将|未|(?:^|并)不|(?:无|不|约|超过|不足|不到|至少|低于|高于|不会|或|会|应|拟|可|能|否|不曾|大概)$/.test(
      predicate,
    )
  )
    return null
  return {
    year: Number(match[2]),
    area: match[1],
    part: match[3],
    base: match[4],
    value: Number(match[5]),
    ref: e.id,
  }
}
function scope(o: Observation) {
  return JSON.stringify([o.area, o.part, o.base])
}

// A task association is necessary but not enough to treat two observations as comparable.
export function checkQuestion(question: Question, items: Evidence[]) {
  const tasks = new Set(question.tasks.map((t) => t.id))
  const sources = items.filter((e) => e.hits.some((h) => tasks.has(h.task)))
  const rows = sources.map(observation).filter((m): m is Observation => !!m)
  const parsed = new Set(rows.map((r) => r.ref))
  const unparsed = sources.filter((s) => (!s.origin || !s.copy) && !parsed.has(s.id))
  const copies = sources.filter((s) => s.origin && s.copy)
  const claims = new Map<string, Observation>()
  for (const row of rows) claims.set(JSON.stringify([scope(row), row.year, row.value]), row)
  const metrics = Array.from(claims.values(), (row) => {
    const same = rows.filter((other) => scope(other) === scope(row) && row.year === other.year)
    return {
      ...row,
      support: same.filter((x) => x.value === row.value).map((x) => x.ref),
      against: same.filter((x) => x.value !== row.value).map((x) => x.ref),
      limits: rows.filter((x) => scope(x) !== scope(row)).map((x) => x.ref),
    }
  })
  const changes: Change[] = [],
    gaps: string[] = []
  for (const key of new Set(rows.map(scope))) {
    const group = metrics.filter((m) => scope(m) === key).sort((a, b) => a.year - b.year)
    if (group.some((m) => m.against.length)) {
      gaps.push(group[0].part + '存在同年同口径数据冲突，需复查原表。')
      continue
    }
    if (group.length < 2) continue
    const from = group[group.length - 2],
      to = group[group.length - 1]
    changes.push({
      from,
      to,
      delta: Math.round((to.value - from.value) * 1e6) / 1e6,
      refs: [from.ref, to.ref],
    })
  }
  if (/付费|支付意愿|购买意愿|willingness to pay/i.test(question.question))
    gaps.push('付费意愿待核实，需直接调查或交易证据，不能由人口变化推断。')
  if (!changes.length)
    gaps.push(
      metrics.length
        ? '缺少两个可比年份的同口径数据，趋势待核实。'
        : '缺少可自动核实的直接证据，请查阅原文或补充材料。',
    )
  if (sources.some((x) => !x.origin)) gaps.push('转载链有冲突或循环，需核实原始出处。')
  return { question, metrics, changes, gaps, sources, unparsed, copies }
}
