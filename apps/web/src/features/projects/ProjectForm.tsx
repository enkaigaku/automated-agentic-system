import type { FieldErrors, Project, ProjectInput } from '@research/projects'
import { ArrowRight, Check } from 'lucide-react'

export function formValues(project?: Project): ProjectInput {
  return {
    name: project?.name ?? '',
    topic: project?.topic ?? '',
    objective: project?.objective ?? '',
    scope: project?.scope ?? '',
    budgetInput: project?.budgetJpy?.toString() ?? '',
  }
}

const fields = [
  ['name', '项目名称', '例如：东京独居老人市场'],
  ['topic', '研究主题', '你希望回答什么问题？'],
  ['objective', '研究目标', '研究结果将帮助你做出什么决定？'],
  ['scope', '研究范围', '例如：地区、目标人群、时间范围'],
  ['budgetInput', '项目预算', '留空表示暂未设置'],
] as const
type Props = {
  creating: boolean
  values: ProjectInput
  disabled: boolean
  errors: FieldErrors
  onChange: (values: ProjectInput) => void
  onSave: () => void
  onCancel: () => void
}

export function ProjectForm({
  creating,
  values,
  disabled,
  errors,
  onChange,
  onSave,
  onCancel,
}: Props) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        onSave()
      }}
    >
      <fieldset disabled={disabled}>
        {fields.map(([key, label, placeholder]) => {
          const required = key === 'name' || key === 'topic'
          return (
            <div key={key} className={'field ' + key}>
              <label htmlFor={key}>
                {label}
                {required ? <span aria-hidden="true"> *</span> : <small>选填</small>}
              </label>
              {key === 'budgetInput' ? (
                <div className="money">
                  <input
                    id={key}
                    name={key}
                    aria-invalid={!!errors[key]}
                    inputMode="numeric"
                    type="text"
                    value={values[key]}
                    placeholder={placeholder}
                    onChange={(e) => onChange({ ...values, [key]: e.target.value })}
                  />
                  <span>日元</span>
                </div>
              ) : (
                <textarea
                  id={key}
                  name={key}
                  required={required}
                  aria-invalid={!!errors[key]}
                  rows={key === 'name' ? 1 : 2}
                  value={values[key]}
                  placeholder={placeholder}
                  onChange={(e) => onChange({ ...values, [key]: e.target.value })}
                />
              )}
              {errors[key] && (
                <div className="error" role="alert">
                  {errors[key]}
                </div>
              )}
            </div>
          )
        })}
      </fieldset>
      <div className="actions">
        <button type="button" className="secondary" disabled={disabled} onClick={onCancel}>
          取消
        </button>
        <button type="submit" disabled={disabled} className="primary">
          {creating ? <ArrowRight /> : <Check />}
          {creating ? '创建项目' : '保存修改'}
        </button>
      </div>
    </form>
  )
}
