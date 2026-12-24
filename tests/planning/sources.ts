import { sample } from './trial'
import type { Source } from '../../packages/planning/src'

export const A = sample

export const B = {
  ...sample,
  title: '家庭统计表',
  url: 'https://example.org/b',
  locator: '第 2 行',
  text: '甲地区 2023 年老年单人户占全部家庭的 13%',
}

export const C = {
  ...sample,
  url: 'https://example.org/c',
  text: '甲地区 2023 年独居老人占当地 65 岁及以上人口的 22%',
}

export const D = {
  ...C,
  url: 'https://example.org/d',
  locator: '第 1 段',
  title: '转载文章',
  original: C.url,
}

export const material = (...sources: Source[]) =>
  sources.map((s, i) => ({
    ...s,
    at: i,
    id: crypto.randomUUID(),
    task: 'table',
    event: crypto.randomUUID(),
  }))
