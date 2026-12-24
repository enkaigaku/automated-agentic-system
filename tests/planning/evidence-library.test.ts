import { it, expect } from 'vitest'
import { library } from '../../packages/planning/src/evidence'
import { trial } from './trial'
import { A, B, C, D, material } from './sources'

it('004 AC-01、02 同段重采、原文更新和转载链', () => {
  const docs = material(
    A,
    { ...A, url: A.url + '#para' },
    C,
    D,
    { ...D, url: B.url, original: D.url },
    { ...A, text: '修订后的原文' },
  )
  const { items, count } = library(docs)
  expect(items).toHaveLength(5)
  expect(count).toBe(2)
  expect(items[0].id).toBe(docs[0].id)
  expect(items[0].hits).toHaveLength(2)
  expect(items[3].origin).toBe(C.url)
})
it('004 AC-02 矛盾和循环不得提供独立支持', () => {
  for (const doc of [
    { ...D, original: B.url },
    { ...C, original: D.url },
  ]) {
    const result = library(material(D, doc))
    expect(result.count).toBe(0)
    expect(result.items[0].origin).toBeNull()
  }
})
it('004 AC-03 同一材料来自两个任务，持久化后可定位', async () => {
  const { run, id, start } = await trial()
  run.command(id, { ...start, queries: ['人口', '独居'] })
  await run.idle()
  const r = run.read(id).runs[0]
  const { items } = library(r.records)
  expect(items).toHaveLength(1)
  expect(items[0].hits.map((x) => x.task)).toEqual(['table', 'survey'])
  for (const x of items[0].hits)
    expect(r.events.find((e) => e.id === x.event)).toMatchObject({ kind: 'saved', task: x.task })
  expect(library(run.read(id).runs[0].records)).toEqual(library(r.records))
})
