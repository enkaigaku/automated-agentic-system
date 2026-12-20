import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { contentSchema, type Content } from '@research/planning'
import { Confirm } from '../projects/Common'

const task = () => ({ id: crypto.randomUUID(), action: '', method: '', materials: '' })
const labels = { action: '要做什么', method: '研究方法', materials: '所需资料' }

export function Editor({
  value,
  change,
  disabled,
  onSave,
  onCancel,
  stale,
}: {
  value: Content
  change: (next: Content) => void
  disabled: boolean
  stale: boolean
  onSave: (c: Content) => void
  onCancel: () => void
}) {
  const [removing, setRemoving] = useState<string>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const removal = value.questions.find((q) => q.id === removing)
  function update(edit: (draft: Content) => void) {
    if (disabled || stale) return
    const copy = structuredClone(value)
    edit(copy)
    change(copy)
    setErrors({})
  }
  function submit() {
    if (disabled || stale) return
    const parsed = contentSchema.safeParse(value)
    if (parsed.success) {
      onSave(parsed.data)
      return
    }
    const next: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      next[path] =
        path === 'questions'
          ? '请添加研究问题'
          : path.endsWith('.tasks')
            ? '每个问题至少需要一项任务'
            : '请填写此项'
    }
    setErrors(next)
    document.getElementById(Object.keys(next)[0])?.focus()
  }
  function field(
    path: string,
    label: string,
    text: string,
    write: (draft: Content, next: string) => void,
  ) {
    return (
      <div key={path}>
        <label htmlFor={path}>{label}</label>
        <textarea
          id={path}
          rows={2}
          value={text}
          aria-invalid={!!errors[path]}
          aria-describedby={errors[path] ? path + '-error' : undefined}
          onChange={(e) => update((d) => write(d, e.target.value))}
        />
        {errors[path] && (
          <p className="error" id={path + '-error'}>
            {errors[path]}
          </p>
        )}
      </div>
    )
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <fieldset disabled={disabled || stale}>
        {value.questions.map((q, i) => {
          const prefix = 'questions.' + i
          return (
            <div key={q.id} className="edit-question">
              <div className="plan-row">
                <strong>问题 {i + 1}</strong>
                <button
                  type="button"
                  className="plan-link danger"
                  onClick={() => setRemoving(q.id)}
                >
                  <Trash2 />
                  删除问题
                </button>
              </div>
              {field(prefix + '.question', '研究问题 ' + (i + 1), q.question, (d, next) => {
                d.questions[i].question = next
              })}
              {q.tasks.map((t, j) => (
                <div className="edit-task" key={t.id}>
                  <div className="plan-row">
                    <strong>
                      任务 {i + 1}.{j + 1}
                    </strong>
                    <button
                      type="button"
                      className="plan-link danger"
                      onClick={() => update((d) => d.questions[i].tasks.splice(j, 1))}
                    >
                      删除任务
                    </button>
                  </div>
                  {(['action', 'method', 'materials'] as const).map((k) =>
                    field(prefix + '.tasks.' + j + '.' + k, labels[k], t[k], (d, next) => {
                      d.questions[i].tasks[j][k] = next
                    }),
                  )}
                </div>
              ))}
              {errors[prefix + '.tasks'] && (
                <p className="error" role="alert">
                  {errors[prefix + '.tasks']}
                </p>
              )}
              <button
                type="button"
                className="plan-link"
                id={prefix + '.tasks'}
                onClick={() => update((d) => d.questions[i].tasks.push(task()))}
              >
                <Plus />
                添加任务
              </button>
            </div>
          )
        })}
        {errors.questions && (
          <p className="error" role="alert">
            {errors.questions}
          </p>
        )}
        <button
          type="button"
          className="secondary"
          id="questions"
          onClick={() =>
            update((d) =>
              d.questions.push({ id: crypto.randomUUID(), question: '', tasks: [task()] }),
            )
          }
        >
          <Plus />
          添加问题
        </button>
      </fieldset>
      <div className="actions">
        <button type="button" className="secondary" disabled={disabled} onClick={onCancel}>
          取消编辑
        </button>
        <button className="primary" disabled={disabled || stale}>
          保存草稿
        </button>
      </div>
      {removal && !stale && (
        <Confirm
          title="删除这个问题？"
          confirm="删除问题及任务"
          onCancel={() => setRemoving(undefined)}
          onConfirm={() => {
            update((d) => {
              d.questions = d.questions.filter((q) => q.id !== removal.id)
            })
            setRemoving(undefined)
          }}
        >
          <p>下列 {removal.tasks.length} 项任务会一并删除。</p>
          <ul>
            {removal.tasks.map((t) => (
              <li key={t.id}>{t.action || '未命名任务'}</li>
            ))}
          </ul>
        </Confirm>
      )}
    </form>
  )
}
