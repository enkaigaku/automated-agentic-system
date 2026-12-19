import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const rules = JSON.parse(readFileSync(new URL('./reliability.json', import.meta.url), 'utf8'))

export function selectRules(paths) {
  return rules.filter((rule) =>
    paths.some((path) => rule.paths.some((prefix) => path.startsWith(prefix))),
  )
}

export function history(comments, head) {
  const reports = new Map()
  for (const comment of comments) {
    if (comment.user?.login !== 'github-actions[bot]') continue
    const match = /^## Claude 审查 · ([a-f0-9]{40})\r?\n/.exec(comment.body)
    if (!match || match[1] === head) continue
    reports.delete(match[1])
    reports.set(match[1], { sha: match[1], report: comment.body.slice(match[0].length, 8050) })
  }
  return [...reports.values()].slice(-3)
}

export function eligible(pr, repo, head) {
  return (
    /^[0-9a-f]{40}$/.test(head) &&
    pr.state === 'open' &&
    pr.draft === false &&
    pr.user?.type === 'User' &&
    pr.head?.repo?.full_name === repo &&
    pr.base?.repo?.full_name === repo &&
    pr.base?.ref === 'main' &&
    pr.head.sha === head
  )
}

export function context(base, head, comments) {
  const range = base + '...' + head
  const paths = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', range], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
  return { base, head, paths, checks: selectRules(paths), previous: history(comments, head) }
}

if (import.meta.main) {
  const { PR, HEAD_SHA, GITHUB_REPOSITORY, GITHUB_SHA } = process.env
  const api = (...args) =>
    JSON.parse(execFileSync('gh', ['api', ...args], { maxBuffer: 16 * 1024 * 1024 }))
  const pr = api('repos/' + GITHUB_REPOSITORY + '/pulls/' + PR)
  if (!eligible(pr, GITHUB_REPOSITORY, HEAD_SHA)) throw new Error('Ineligible or superseded PR')
  const pages = api(
    '--paginate',
    '--slurp',
    'repos/' + GITHUB_REPOSITORY + '/issues/' + PR + '/comments?per_page=100',
  )
  writeFileSync(
    'review-context.json',
    JSON.stringify(context(GITHUB_SHA, HEAD_SHA, pages.flat()), null, 2),
  )
}
