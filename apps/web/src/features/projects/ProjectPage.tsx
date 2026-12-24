import { Link, useLocation, useBlocker, useNavigate, useRouter } from '@tanstack/react-router'
import { Archive, CheckCircle2, Pencil, RotateCw, FolderOpen } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  normalize,
  ProjectError,
  type Command,
  type Project,
  type FieldErrors,
} from '@research/projects'
import { get, submit } from './api'
import { recover, persist, clear } from './submission'
import { ProjectForm, formValues } from './ProjectForm'
import { ArchiveProject } from './ArchiveProject'
import { Back, Confirm, time } from './Common'

declare module '@tanstack/react-router' {
  interface HistoryState {
    createdId?: string
  }
}
const labels = { objective: '研究目标', scope: '研究范围', budgetJpy: '项目预算' }
function Details({ project }: { project: Project }) {
  return (
    <article className="details">
      <dl>
        {Object.entries({
          研究主题: project.topic,
          研究目标: project.objective,
          研究范围: project.scope,
          项目预算:
            project.budgetJpy === null ? null : project.budgetJpy.toLocaleString('en-US') + ' 日元',
        }).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? <span className="muted">未设置</span>}</dd>
          </div>
        ))}
      </dl>
      {!project.archivedAt && (
        <div className="readiness">
          {project.readyForPlanning ? (
            <>
              <CheckCircle2 size={16} />
              规划资料已齐备
            </>
          ) : (
            '规划前待补充：' + project.missingFields.map((key) => labels[key]).join('、')
          )}
        </div>
      )}
      {!!project.artifactRefs.length && (
        <section>
          <h3>历史成果</h3>
          {project.artifactRefs.map((item) => (
            <p key={item.artifactId}>
              {item.label} · {item.artifactId}
            </p>
          ))}
        </section>
      )}
      <footer>
        更新于 {time(project.updatedAt)} · v{project.version}
        <br />
        ID {project.id}
      </footer>
    </article>
  )
}

function pendingInput(command: Command | null) {
  if (command?.action === 'create') return command.body
  if (command?.action === 'update') return command.body.fields
}

function editBase(project?: Project, recovered?: Command | null) {
  if (!project) return
  // A recovered command can outlive its snapshot. Even a failed replay must not
  // promote the old fields to a newer version loaded during navigation.
  const version = recovered?.action === 'update' ? recovered.body.expectedVersion : project.version
  const initial = version === project.version ? formValues(project) : null
  return { id: project.id, version, initial }
}

export function ProjectPage({ project }: { project?: Project }) {
  const router = useRouter()
  const navigate = useNavigate()
  const [pending, setPending] = useState(() => recover(project?.id))
  const [editing, setEditing] = useState(!project || pending?.action === 'update')
  const [base, setBase] = useState(() => editBase(project, pending))
  const [conflictingVersion, setConflictingVersion] = useState<number>()
  const [fresh, setFresh] = useState(project)
  const latest = project && fresh && fresh.version > project.version ? fresh : project
  const [values, setValues] = useState(() => pendingInput(pending) ?? formValues(project))
  const [archive, setArchive] = useState<Project>()
  const [discard, setDiscard] = useState<'archive' | 'cancel'>()
  const [problem, setProblem] = useState<ProjectError>()
  const [storageFailed, setStorageFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const createdId = useLocation({ select: (l) => l.state.createdId })
  const [saved, setSaved] = useState(() => !!project && createdId === project.id)
  const inFlight = useRef(false)
  const leaving = useRef(false)
  const dirty =
    editing && JSON.stringify(values) !== JSON.stringify(base ? base.initial : formValues())
  const blocked = useBlocker({
    shouldBlockFn: () => !leaving.current && (busy || dirty || !!pending),
    enableBeforeUnload: busy || dirty || !!pending,
    withResolver: true,
  })
  const stale = editing && base && latest && base.version !== latest.version
  const staleArchive = !!archive && archive.version !== latest?.version
  const conflict =
    !!stale || staleArchive || (problem?.status === 409 && problem.code !== 'KEY_REUSED')
  const needsRefresh = latest && latest.version === (conflictingVersion ?? base?.version)
  const locked = busy || !!pending
  const archived = !!latest?.archivedAt

  // A background refresh is comparison data only. Never attach its version to the user's old fields.
  const projectId = project?.id
  const refresh = useCallback(async () => {
    if (!projectId) return
    const next = await get(projectId)
    setFresh((current) => (!current || next.version > current.version ? next : current))
  }, [projectId])
  useEffect(() => {
    function onFocus() {
      if (!inFlight.current) void refresh().catch(() => {})
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  function reset(snapshot = latest) {
    setValues(formValues(snapshot))
    setBase(editBase(snapshot))
    setArchive(undefined)
    setConflictingVersion(undefined)
    setEditing(false)
    setProblem(undefined)
    setSaved(false)
  }
  async function send(command: Command) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setSaved(false)
    setProblem(undefined)
    setStorageFailed(!persist(command))
    setPending(command)
    try {
      let receipt
      try {
        receipt = await submit(command)
      } catch (error) {
        const failure =
          error instanceof ProjectError
            ? error
            : new ProjectError('RESULT_UNKNOWN', '请核对提交结果')
        setProblem(failure)
        if (failure.code !== 'RESULT_UNKNOWN') {
          clear(command)
          setPending(null)
        }
        if (failure.status === 409 && command.action !== 'create') {
          setConflictingVersion(command.body.expectedVersion)
          await refresh().catch(() => {})
        }
        if (failure.fields) focusError(failure.fields)
        return
      }
      clear(command)
      setPending(null)
      setEditing(false)
      setSaved(true)
      leaving.current = true
      if (command.action === 'create') {
        await navigate({
          to: '/projects/$projectId',
          params: { projectId: receipt.projectId },
          state: { createdId: receipt.projectId },
          replace: true,
          ignoreBlocker: true,
        })
      } else {
        await router.invalidate({ sync: true })
      }
    } finally {
      leaving.current = false
      inFlight.current = false
      setBusy(false)
    }
  }
  function focusError(fields: FieldErrors) {
    requestAnimationFrame(() => document.getElementById(Object.keys(fields)[0])?.focus())
  }
  function save() {
    if (locked || conflict || archived) return
    try {
      normalize(values)
    } catch (e) {
      if (!(e instanceof ProjectError)) throw e
      setProblem(e)
      if (e.fields) focusError(e.fields)
      return
    }
    const key = crypto.randomUUID()
    void send(
      base
        ? {
            action: 'update',
            target: base.id,
            key,
            body: { expectedVersion: base.version, fields: values },
          }
        : { action: 'create', key, body: values },
    )
  }
  function cancel() {
    if (!latest) {
      void navigate({ to: '/projects' })
      return
    }
    if (dirty) setDiscard('cancel')
    else reset()
  }
  function startArchive() {
    if (dirty) setDiscard('archive')
    else {
      reset()
      setArchive(latest)
    }
  }
  function acceptLatest() {
    if (!latest) return
    reset()
    if (!archived && editing) setEditing(true)
  }

  return (
    <main className="narrow">
      <Back archived={archived} />
      <div className="title">
        <h1>{!latest ? '新建研究项目' : editing ? '编辑项目' : latest.name}</h1>
        {latest && !archived && !locked && !conflict && (
          <div className="actions">
            <button className="secondary" onClick={startArchive}>
              <Archive />
              归档
            </button>
            {!editing && (
              <button
                className="primary"
                onClick={() => {
                  reset()
                  setEditing(true)
                }}
              >
                <Pencil />
                编辑项目
              </button>
            )}
          </div>
        )}
      </div>
      {latest && !editing && !locked && !conflict && (
        <div className="planning-entry">
          <Link
            className="secondary"
            to="/projects/$projectId/planning"
            params={{ projectId: latest.id }}
          >
            研究规划
          </Link>
          <Link
            className="secondary"
            to="/projects/$projectId/research"
            params={{ projectId: latest.id }}
          >
            研究执行
          </Link>
        </div>
      )}
      {busy ? (
        <p role="status">正在提交…{storageFailed ? '暂存不可用，请勿刷新页面。' : ''}</p>
      ) : pending ? (
        <div className="alert" role="alert">
          提交结果待核对{storageFailed ? '，暂存不可用，请勿刷新页面' : ''}
          <button className="secondary" onClick={() => void send(pending)}>
            <RotateCw />
            重试核对
          </button>
        </div>
      ) : conflict && latest ? (
        <div className="alert" role="alert">
          <strong>{archived ? '项目已归档，请核对最新内容' : '项目已更新，请核对最新内容'}</strong>
          {!needsRefresh && (
            <>
              <h3>{latest.name}</h3>
              <Details project={latest} />
            </>
          )}
          {needsRefresh ? (
            <button className="secondary" onClick={() => void refresh().catch(() => {})}>
              重试读取
            </button>
          ) : (
            <button className="secondary" onClick={acceptLatest}>
              {archived ? '查看归档' : editing ? '按最新版重新编辑' : '已核对'}
            </button>
          )}
        </div>
      ) : problem && !problem.fields ? (
        <p role="alert" className="alert">
          {problem.message}
        </p>
      ) : saved ? (
        <p role="status" className="success">
          已保存
        </p>
      ) : null}
      {dirty && !conflict && !locked && <p className="muted">有未保存的修改</p>}
      {archived && <p className="muted">已归档 · 仅供查阅</p>}
      <section className="panel editor">
        {editing ? (
          <ProjectForm
            creating={!latest}
            values={values}
            disabled={locked || conflict || archived}
            errors={problem?.fields ?? {}}
            onChange={(next) => {
              setValues(next)
              setProblem(undefined)
            }}
            onSave={save}
            onCancel={cancel}
          />
        ) : (
          latest && (
            <>
              <div className="status">
                <FolderOpen size={16} />
                {archived ? '已归档' : '草稿'}
              </div>
              <Details project={latest} />
            </>
          )
        )}
      </section>
      {archive && !staleArchive && (
        <ArchiveProject
          snapshot={archive}
          onCancel={() => setArchive(undefined)}
          onConfirm={() => {
            setArchive(undefined)
            if (archive.version === latest?.version)
              void send({
                action: 'archive',
                key: crypto.randomUUID(),
                target: archive.id,
                body: { expectedVersion: archive.version },
              })
          }}
        />
      )}
      {discard && (
        <Confirm
          title="放弃未保存的修改？"
          confirm="放弃修改"
          onCancel={() => setDiscard(undefined)}
          onConfirm={() => {
            reset()
            if (discard === 'archive') setArchive(latest)
            setDiscard(undefined)
          }}
        >
          <p>已保存的资料会保留。</p>
        </Confirm>
      )}
      {blocked.status === 'blocked' && (
        <Confirm
          title="离开当前页面？"
          confirm="放弃修改"
          onCancel={blocked.reset}
          onConfirm={blocked.proceed}
        >
          <p>尚未保存的内容将丢失。</p>
        </Confirm>
      )}
    </main>
  )
}
