import { existsSync, globSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import GithubSlugger from 'github-slugger'
import { marked } from 'marked'
import { parse } from 'yaml'

const ignored = new Set([
  '.git',
  'node_modules',
  '.output',
  '.nitro',
  '.tanstack',
  'dist',
  'test-results',
  'playwright-report',
])
const mapFile = 'docs/architecture/module-map.md'

function* markdownFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory() && !ignored.has(entry.name)) yield* markdownFiles(path)
    if (entry.isFile() && /\.md$/i.test(entry.name)) yield path
  }
}

function headingText(tokens) {
  return tokens
    .map((token) => (token.tokens ? headingText(token.tokens) : (token.text ?? '')))
    .join('')
}

function readPage(path) {
  const slugger = new GithubSlugger()
  const anchors = new Set()
  const links = []
  const scripts = []
  marked.walkTokens(marked.lexer(readFileSync(path, 'utf8')), (token) => {
    if (token.type === 'heading') anchors.add(slugger.slug(headingText(token.tokens)))
    if (token.type === 'link' || token.type === 'image') links.push(token.href)
    if (
      token.type === 'codespan' ||
      (token.type === 'code' && /^(sh|bash|shell)$/.test(token.lang))
    ) {
      for (const match of token.text.matchAll(
        /(?:^|[;&|])\s*pnpm\s+(run\s+)?([a-zA-Z][\w:.-]*)/gm,
      )) {
        if (match[1] || !['install', 'exec'].includes(match[2])) scripts.push(match[2])
      }
    }
  })
  return { anchors, links, scripts }
}

function inside(root, path) {
  return path === root || path.startsWith(root + sep)
}

export function checkDocs(directory) {
  const root = realpathSync(directory)
  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts
  const { packages } = parse(readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8'))
  const modules = globSync(
    packages.map((pattern) => pattern + '/package.json'),
    { cwd: root },
  )
  const pages = new Map()
  for (const path of markdownFiles(root)) pages.set(path, readPage(path))
  const mapped = new Set()
  const errors = []
  for (const [path, page] of pages) {
    const name = relative(root, path).split(sep).join('/')
    for (const script of page.scripts) {
      if (!Object.hasOwn(scripts, script)) errors.push(`${name} 缺少根脚本 pnpm ${script}`)
    }
    for (const href of page.links) {
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) continue
      const [url, fragment] = href.split('#', 2)
      let target, anchor
      try {
        const file = decodeURIComponent(url.split('?')[0])
        target = file ? resolve(dirname(path), file) : path
        anchor = decodeURIComponent(fragment ?? '')
      } catch {
        errors.push(`${name} 无效编码 ${href}`)
        continue
      }
      if (!inside(root, target) || !existsSync(target) || !inside(root, realpathSync(target))) {
        errors.push(`${name} 路径不存在或越界 ${href}`)
        continue
      }
      target = realpathSync(target)
      if (anchor && /\.md$/i.test(target) && !pages.get(target)?.anchors.has(anchor)) {
        errors.push(`${name} 找不到标题 ${href}`)
      }
      if (name === mapFile) mapped.add(target)
    }
  }
  for (const manifest of modules) {
    const path = join(root, manifest)
    if (!mapped.has(path) && !mapped.has(dirname(path)))
      errors.push(`${mapFile} 未列出 ${manifest}`)
  }
  return { errors, files: pages.size, modules: modules.length }
}

if (import.meta.main) {
  const result = checkDocs(process.cwd())
  console.log(`检查了 ${result.files} 份 Markdown 和 ${result.modules} 个工作区模块`)
  for (const error of result.errors) console.error(error)
  if (result.errors.length) process.exitCode = 1
}
