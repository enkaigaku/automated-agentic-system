import { Link, useRouter, useLocation } from '@tanstack/react-router'
import { ArrowLeft, FolderX, RotateCw, TriangleAlert } from 'lucide-react'
import { ProjectError } from '@research/projects'
import { useEffect, useRef, type ReactNode } from 'react'

export function Back({ archived = false }: { archived?: boolean }) {
  return (
    <Link className="back" to="/projects" search={{ archived: archived || undefined }}>
      <ArrowLeft size={17} />
      {archived ? '已归档' : '研究项目'}
    </Link>
  )
}

export function ReadError({ error }: { error: unknown }) {
  const router = useRouter()
  const saved = useLocation({
    select: (location) =>
      !!location.state.createdId && location.pathname === '/projects/' + location.state.createdId,
  })
  const missing = error instanceof ProjectError && error.code === 'NOT_FOUND'
  return (
    <main>
      <Back />
      <div className="notice panel">
        {missing ? <FolderX /> : <TriangleAlert />}
        {saved && !missing && <p role="status">项目已保存，重试只会重新读取详情。</p>}
        <h2>{missing ? '找不到这个项目' : '暂时无法读取项目'}</h2>
        {!missing && (
          <button className="secondary" onClick={() => void router.invalidate()}>
            <RotateCw />
            重试读取
          </button>
        )}
      </div>
    </main>
  )
}

export function Loading() {
  return (
    <main className="notice" role="status">
      正在读取项目…
    </main>
  )
}

export function Confirm({
  title,
  children,
  onCancel,
  onConfirm,
  confirm,
}: {
  title: string
  children: ReactNode
  onCancel: () => void
  onConfirm: () => void
  confirm: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={onCancel}>
      <h2>{title}</h2>
      {children}
      <div className="actions">
        <button className="secondary" onClick={onCancel}>
          {confirm === '放弃修改' ? '继续编辑' : '取消'}
        </button>
        <button className="primary" onClick={onConfirm}>
          {confirm}
        </button>
      </div>
    </dialog>
  )
}

export function time(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}
