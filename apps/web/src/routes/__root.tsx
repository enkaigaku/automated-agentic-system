import { HeadContent, Scripts, createRootRoute, Link } from '@tanstack/react-router'
import { Database } from 'lucide-react'
import type { ReactNode } from 'react'
import '../app.css'

export const Route = createRootRoute({
  head: () => ({
    links: [{ rel: 'icon', href: 'data:,' }],
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'ResearchOS · 研究项目' },
    ],
  }),
  shellComponent: Shell,
  notFoundComponent: () => (
    <main>
      页面不存在 <Link to="/">返回项目</Link>
    </main>
  ),
})

function Shell({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <HeadContent />
      </head>
      <body>
        <header>
          <div className="bar">
            <Link to="/" className="brand">
              <span className="mark">
                <i />
                <i />
                <i />
              </span>
              ResearchOS
            </Link>
            <div className="local">
              <Database size={16} />
              {__RESEARCH_DEV__ && import.meta.env.VITE_RESEARCH_OS_MODE === 'mock'
                ? '模拟工作区 · 不外发、不计费'
                : '本地工作区'}
            </div>
          </div>
        </header>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
