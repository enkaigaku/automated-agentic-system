import { commandSchema, type Command } from '@research/projects'

function storageKey(id?: string) {
  return 'research:pending:' + (id ?? 'new')
}

export function recover(id?: string) {
  try {
    const stored = sessionStorage.getItem(storageKey(id))
    if (!stored) return null
    const command = commandSchema.parse(JSON.parse(stored))
    return (command.action === 'create' ? undefined : command.target) === id ? command : null
  } catch {
    return null
  }
}

export function persist(command: Command) {
  try {
    const key = storageKey(command.action === 'create' ? undefined : command.target)
    sessionStorage.setItem(key, JSON.stringify(command))
    return true
  } catch {
    return false
  }
}

export function clear(command: Command) {
  const id = command.action === 'create' ? undefined : command.target
  try {
    if (recover(id)?.key === command.key) sessionStorage.removeItem(storageKey(id))
  } catch {
    /* Storage may be disabled for this tab. */
  }
}
