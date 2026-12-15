import { createFileRoute, Link } from '@tanstack/react-router'
import {
  Archive,
  Plus,
  FolderOpen,
  Clock3,
  ChevronRight,
  Sparkle,
  Search,
  Files,
} from 'lucide-react'
import { list } from '../../features/projects/api'
import { Loading, ReadError, time } from '../../features/projects/Common'

export const Route = createFileRoute('/projects/')({
  ssr: false,
  validateSearch: (search): { archived?: boolean } =>
    search.archived === true || search.archived === 'true' ? { archived: true } : {},
  loaderDeps: ({ search }) => ({ archived: !!search.archived }),
  loader: ({ deps }) => list(deps.archived),
  pendingComponent: Loading,
  errorComponent: ReadError,
  component: Projects,
})

function Illustration() {
  return (
    <div className="illustration" aria-hidden="true">
      <div className="orbit" />
      <div className="folder">
        <div className="sheet rear" />
        <div className="sheet">
          <div className="paper-line" />
          <div className="paper-line short" />
          <div className="bars">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="cover">
          <div />
          <div />
        </div>
      </div>
      <div className="lens">
        <Search size={94} strokeWidth={2.35} />
      </div>
      <Sparkle className="star one" />
      <Sparkle className="star two" />
      <i className="dot first" />
      <i className="dot second" />
    </div>
  )
}
function Projects() {
  const { archived } = Route.useSearch()
  const projects = Route.useLoaderData()
  const add = (
    <Link to="/projects/new" className="primary">
      <Plus />
      新建项目
    </Link>
  )
  return (
    <main>
      <div className="title">
        <h1>研究项目</h1>
        {(archived || projects.length > 0) && add}
      </div>
      <nav>
        <Link to="/projects" search={{}} className={!archived ? 'selected' : ''}>
          <Files />
          我的项目{!archived && <span>{projects.length}</span>}
        </Link>
        <Link to="/projects" search={{ archived: true }} className={archived ? 'selected' : ''}>
          <Archive />
          已归档{archived && <span>{projects.length}</span>}
        </Link>
      </nav>
      {!projects.length ? (
        <section className="empty panel">
          <Illustration />
          <h2>{archived ? '暂无归档项目' : '创建你的第一个研究项目'}</h2>
          <p>
            {archived
              ? '已归档的项目会保留研究资料和历史成果。'
              : '填写项目名称和研究主题，即可保存为草稿。'}
          </p>
          {archived ? (
            <Link className="secondary" to="/projects" search={{}}>
              返回我的项目
            </Link>
          ) : (
            add
          )}
        </section>
      ) : (
        <div className="list">
          {projects.map((item) => (
            <Link
              className="row panel"
              key={item.id}
              to="/projects/$projectId"
              params={{ projectId: item.id }}
            >
              <span className="folder-icon">{archived ? <Archive /> : <FolderOpen />}</span>
              <div className="info">
                <h2>{item.name}</h2>
                <p>{item.topic}</p>
                <div className="metadata">
                  <Clock3 size={14} />
                  {time(item.updatedAt)} <span>·</span> <span title={item.id}>ID {item.id}</span>
                </div>
              </div>
              <span className="badge">{archived ? '已归档' : '草稿'}</span>
              <ChevronRight className="arrow" size={18} />
            </Link>
          ))}
        </div>
      )}
    </main>
  )
}
