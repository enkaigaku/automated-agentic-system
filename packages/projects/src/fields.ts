import { parseBudget } from './budget'
import { ProjectError, type ProjectInput, type FieldErrors, type Missing } from './contracts'

export function normalize(input: ProjectInput) {
  const name = input.name.trim(),
    topic = input.topic.trim()
  const budgetJpy = parseBudget(input.budgetInput)
  const fields: FieldErrors = {}
  if (!name) fields.name = '请填写项目名称'
  if (!topic) fields.topic = '请填写研究主题'
  if (typeof budgetJpy === 'string') fields.budgetInput = budgetJpy
  if (typeof budgetJpy === 'string' || Object.keys(fields).length) {
    throw new ProjectError('INVALID_FIELDS', '请检查标出的字段', fields)
  }
  return {
    name,
    topic,
    objective: input.objective.trim() || null,
    scope: input.scope.trim() || null,
    budgetJpy,
  }
}

export function readiness(fields: ReturnType<typeof normalize>, archived: boolean) {
  const keys: Missing[] = ['objective', 'scope', 'budgetJpy']
  const missingFields = keys.filter((key) => fields[key] === null)
  return { missingFields, readyForPlanning: !archived && !missingFields.length }
}
