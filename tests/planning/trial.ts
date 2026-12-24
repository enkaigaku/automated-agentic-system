import { create, tempDatabase } from '../database'
import { planningService, writeProject } from '../../packages/database/src'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { quoteSchema, requestReceipt, type Source } from '../../packages/planning/src'
import { SyntheticProvider, acceptance } from './provider'

export const key = () => crypto.randomUUID()

export const sample: Source = {
  title: '人口统计表',
  url: 'https://example.org/a',
  locator: '第 3 行',
  text: '甲地区 2022 年独居老人占当地 65 岁及以上人口的 20%',
}

export async function trial() {
  const { db, open } = tempDatabase()
  const id = writeProject(db, create()).projectId
  const plan = planningService(db, new SyntheticProvider())
  const q = quoteSchema.parse(plan.write(id, key(), 'quote', plan.read(id).basis))
  const r = requestReceipt.parse(plan.write(id, key(), 'authorize', acceptance, q.quoteId))
  await plan.run(id, r.requestId)
  plan.write(id, key(), 'confirm', plan.read(id).basis)
  const run = researchService(db, localResearch)
  const start = {
    op: 'start',
    runId: key(),
    basis: plan.read(id).basis,
    tool: 'local',
    sources: [sample],
    queries: ['人口', '意愿'],
    limit: 0,
    price: 0,
    consent: true,
  }
  return { id, db, open, plan, run, start }
}
